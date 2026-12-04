import assert from "node:assert/strict";
import { mkdirSync, readFileSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, test } from "node:test";
import { setDockerExecutor } from "../src/docker.ts";
import {
  execInSandbox,
  leaseSandbox,
  listSandboxes,
  releaseSandbox,
  resolveWorkspace,
  sanitizeProjectName
} from "../src/sandbox.ts";
import { delay, fail, fakeDocker, ok, tempHome } from "./helpers.ts";

let env: ReturnType<typeof tempHome>;

beforeEach(() => {
  env = tempHome();
});
afterEach(() => setDockerExecutor(undefined));

const request = () => ({ project: "my app", task: "t", workspace: env.workspace });

describe("lease capacity", () => {
  test("rejects leases beyond maxSandboxes", async () => {
    setDockerExecutor(fakeDocker().executor);
    await leaseSandbox(request());
    await leaseSandbox(request());
    await assert.rejects(leaseSandbox(request()), /capacity reached \(2\)/);
  });

  test("leases started at the same time are all counted against the cap", async () => {
    const docker = fakeDocker({ run: async () => (await delay(30), ok("cid")) });
    setDockerExecutor(docker.executor);

    const results = await Promise.allSettled([leaseSandbox(request()), leaseSandbox(request()), leaseSandbox(request())]);

    assert.equal(results.filter((r) => r.status === "fulfilled").length, 2);
    assert.equal(results.filter((r) => r.status === "rejected").length, 1);
    assert.equal(docker.calls.filter((c) => c.args[0] === "run").length, 2);
    const leases = listSandboxes();
    assert.equal(leases.length, 2);
    assert.ok(leases.every((lease) => lease.status === "leased"));
  });

  test("overlapping lease and release keep every record", async () => {
    setDockerExecutor(fakeDocker().executor);
    const first = await leaseSandbox(request());

    setDockerExecutor(fakeDocker({ run: async () => (await delay(30), ok("cid")) }).executor);
    const [second] = await Promise.all([leaseSandbox(request()), releaseSandbox(first.id)]);

    const leases = listSandboxes();
    assert.equal(leases.length, 2);
    assert.equal(leases.find((l) => l.id === first.id)?.status, "released");
    assert.equal(leases.find((l) => l.id === second.id)?.status, "leased");
  });
});

describe("lease lifecycle", () => {
  test("lease and release are persisted under AGENTS_FACTORY_HOME", async () => {
    const docker = fakeDocker();
    setDockerExecutor(docker.executor);

    const lease = await leaseSandbox(request());
    assert.equal(lease.status, "leased");
    assert.match(lease.containerName, /^agents-factory-my-app-[0-9a-f]{8}$/);

    const run = docker.calls.find((c) => c.args[0] === "run")!.args;
    assert.ok(run.includes(`type=bind,source=${env.workspace},target=/workspace`));
    assert.ok(!run.includes("-v"));

    const persisted = JSON.parse(readFileSync(join(env.home, "state.json"), "utf8"));
    assert.equal(persisted[0].id, lease.id);
    assert.equal(persisted[0].status, "leased");

    assert.deepEqual(await releaseSandbox(lease.id), { released: true, containerMissing: false });
    const after = JSON.parse(readFileSync(join(env.home, "state.json"), "utf8"));
    assert.equal(after[0].status, "released");
    assert.ok(after[0].releasedAt);
    assert.deepEqual(docker.calls.at(-1)!.args, ["rm", "-f", lease.containerName]);
  });

  test("a failed docker run removes the container and frees the slot", async () => {
    const docker = fakeDocker({ run: () => fail(125, "boom") });
    setDockerExecutor(docker.executor);

    await assert.rejects(leaseSandbox(request()), /docker run exited with code 125: boom/);

    const run = docker.calls.find((c) => c.args[0] === "run")!;
    const name = run.args[run.args.indexOf("--name") + 1];
    assert.deepEqual(docker.calls.at(-1)!.args, ["rm", "-f", name]);
    const [lease] = listSandboxes();
    assert.equal(lease.status, "failed");
    assert.match(lease.error!, /boom/);

    setDockerExecutor(fakeDocker().executor);
    await leaseSandbox(request());
    await leaseSandbox(request());
  });

  test("a timed-out docker run also triggers cleanup", async () => {
    const docker = fakeDocker({ run: () => fail(null, "", { timedOut: true, signal: "SIGKILL" }) });
    setDockerExecutor(docker.executor);
    await assert.rejects(leaseSandbox(request()), /docker run timed out/);
    assert.equal(docker.calls.at(-1)!.args[0], "rm");
  });

  test("the image is pulled with a long timeout when missing", async () => {
    const docker = fakeDocker({ "image inspect": () => fail(1, "No such image") });
    setDockerExecutor(docker.executor);
    await leaseSandbox(request());
    const pull = docker.calls.find((c) => c.args[0] === "pull")!;
    assert.equal(pull.options.timeoutMs, 600_000);
    assert.equal(docker.calls.find((c) => c.args[0] === "run")!.options.timeoutMs, 120_000);
  });

  test("releasing a lease whose container vanished still releases it", async () => {
    setDockerExecutor(fakeDocker({ rm: () => fail(1, "Error response from daemon: No such container: x") }).executor);
    const lease = await leaseSandbox(request());
    assert.deepEqual(await releaseSandbox(lease.id), { released: true, containerMissing: true });
    assert.equal(listSandboxes()[0].status, "released");
    await leaseSandbox(request());
    await leaseSandbox(request());
  });

  test("runs as the configured user", async () => {
    env = tempHome({ user: "1234:5678" });
    const docker = fakeDocker();
    setDockerExecutor(docker.executor);
    await leaseSandbox(request());
    const run = docker.calls.find((c) => c.args[0] === "run")!.args;
    assert.equal(run[run.indexOf("--user") + 1], "1234:5678");
  });
});

describe("execInSandbox", () => {
  async function leased(execHandler: Parameters<typeof fakeDocker>[0]) {
    setDockerExecutor(fakeDocker().executor);
    const lease = await leaseSandbox(request());
    const docker = fakeDocker(execHandler);
    setDockerExecutor(docker.executor);
    return { lease, docker };
  }

  test("wraps the command in an in-container timeout and passes exit codes through", async () => {
    const { lease, docker } = await leased({ exec: () => fail(3, "bad") });
    const result = await execInSandbox(lease.id, ["npm", "test", "--watch"], 5000);
    assert.deepEqual(docker.calls[0].args, [
      "exec", lease.containerName, "timeout", "--signal=KILL", "5.000", "npm", "test", "--watch"
    ]);
    assert.equal(result.exitCode, 3);
    assert.equal(result.signal, null);
    assert.equal(result.timedOut, false);
    assert.equal(result.stderr, "bad");
  });

  test("success maps to exit code 0", async () => {
    const { lease } = await leased({ exec: () => ok("v22") });
    const result = await execInSandbox(lease.id, ["node", "-v"]);
    assert.equal(result.exitCode, 0);
    assert.equal(result.stdout, "v22");
  });

  test("a command killed by the in-container timeout is reported as timed out", async () => {
    const { lease } = await leased({ exec: async () => (await delay(60), fail(137)) });
    const result = await execInSandbox(lease.id, ["sleep", "100"], 50);
    assert.equal(result.timedOut, true);
    assert.equal(result.exitCode, null);
    assert.equal(result.signal, "SIGKILL");
  });

  test("exit code 137 before the deadline is not a timeout", async () => {
    const { lease } = await leased({ exec: () => fail(137) });
    const result = await execInSandbox(lease.id, ["x"], 60_000);
    assert.equal(result.timedOut, false);
    assert.equal(result.exitCode, 137);
  });

  test("the client-side backstop timeout is reported as timed out", async () => {
    const { lease, docker } = await leased({ exec: () => fail(null, "", { timedOut: true, signal: "SIGKILL" }) });
    const result = await execInSandbox(lease.id, ["x"], 1000);
    assert.equal(docker.calls[0].options.timeoutMs, 16_000);
    assert.equal(result.timedOut, true);
    assert.equal(result.exitCode, null);
  });

  test("a signal on the docker client is reported as a signal, not exit code 1", async () => {
    const { lease } = await leased({ exec: () => ({ ...fail(null), signal: "SIGTERM" }) });
    const result = await execInSandbox(lease.id, ["x"]);
    assert.equal(result.exitCode, null);
    assert.equal(result.signal, "SIGTERM");
    assert.equal(result.timedOut, false);
  });

  test("output overflow is reported distinctly", async () => {
    const { lease } = await leased({ exec: () => fail(null, "", { outputLimitExceeded: true, signal: "SIGKILL" }) });
    const result = await execInSandbox(lease.id, ["yes"]);
    assert.equal(result.outputLimitExceeded, true);
    assert.equal(result.exitCode, null);
    assert.equal(result.timedOut, false);
  });

  test("rejects bad arguments and unknown sandboxes", async () => {
    const { lease } = await leased({});
    await assert.rejects(execInSandbox(lease.id, []), /non-empty array/);
    await assert.rejects(execInSandbox(lease.id, ["x"], Number.NaN), /positive integer/);
    await assert.rejects(execInSandbox("nope", ["x"]), /No active sandbox/);
  });
});

describe("workspace checks", () => {
  test("accepts the root and folders inside it", () => {
    assert.equal(resolveWorkspace(env.root, [env.root]), env.root);
    assert.equal(resolveWorkspace(env.workspace, [env.root]), env.workspace);
  });

  test("rejects escapes via ..", () => {
    assert.throws(() => resolveWorkspace(join(env.workspace, "..", ".."), [env.root]), /outside the allowed/);
  });

  test("rejects escapes via symlinks", () => {
    const outside = join(env.home, "outside");
    mkdirSync(outside);
    const link = join(env.root, "link");
    symlinkSync(outside, link);
    assert.throws(() => resolveWorkspace(link, [env.root]), /outside the allowed/);
  });

  test("rejects sibling folders that share a prefix", () => {
    const sibling = `${env.root}-evil`;
    mkdirSync(sibling);
    assert.throws(() => resolveWorkspace(sibling, [env.root]), /outside the allowed/);
  });

  test("rejects missing folders", () => {
    assert.throws(() => resolveWorkspace(join(env.root, "missing"), [env.root]), /does not exist/);
  });

  test("leaseSandbox enforces the roots before touching Docker", async () => {
    const docker = fakeDocker();
    setDockerExecutor(docker.executor);
    await assert.rejects(leaseSandbox({ ...request(), workspace: env.home }), /outside the allowed/);
    assert.equal(docker.calls.length, 0);
    assert.deepEqual(listSandboxes(), []);
  });
});

describe("project names", () => {
  test("are sanitised for Docker container names", () => {
    assert.equal(sanitizeProjectName("my-app"), "my-app");
    assert.equal(sanitizeProjectName("My App/../x:y"), "My-App-..-x-y");
    assert.equal(sanitizeProjectName("--.hidden"), "hidden");
    assert.equal(sanitizeProjectName("../"), "project");
    assert.equal(sanitizeProjectName("ünïcode"), "n-code");
    assert.equal(sanitizeProjectName("a".repeat(100)).length, 40);
    for (const name of ["x", "My App", "!!", "a.b_c-d", "trailing---"]) {
      assert.match(sanitizeProjectName(name), /^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/);
    }
  });
});
