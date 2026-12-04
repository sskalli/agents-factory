import assert from "node:assert/strict";
import { test } from "node:test";
import { buildRunArgs, runProcess } from "../src/docker.ts";

const node = (code: string) => ["-e", code];

test("runProcess reports exit codes without throwing", async () => {
  const result = await runProcess(process.execPath, node("process.stdout.write('hi'); process.exit(4)"), { timeoutMs: 5000 });
  assert.equal(result.code, 4);
  assert.equal(result.stdout, "hi");
  assert.equal(result.timedOut, false);
});

test("runProcess kills on timeout and reports the signal", async () => {
  const result = await runProcess(process.execPath, node("setTimeout(() => {}, 10000)"), { timeoutMs: 100 });
  assert.equal(result.timedOut, true);
  assert.equal(result.code, null);
  assert.equal(result.signal, "SIGKILL");
});

test("runProcess reports a signal that ended the process", async () => {
  const result = await runProcess(process.execPath, node("process.kill(process.pid, 'SIGTERM')"), { timeoutMs: 5000 });
  assert.equal(result.code, null);
  assert.equal(result.signal, "SIGTERM");
  assert.equal(result.timedOut, false);
});

test("runProcess stops on output overflow", async () => {
  const result = await runProcess(process.execPath, node("setInterval(() => process.stdout.write('x'.repeat(1000)), 1)"), {
    timeoutMs: 5000,
    maxBuffer: 10_000
  });
  assert.equal(result.outputLimitExceeded, true);
  assert.equal(result.timedOut, false);
  assert.ok(result.stdout.length <= 10_000);
});

test("buildRunArgs uses --mount, quotes awkward paths and sets the user", () => {
  const base = { image: "img", name: "n", memory: "1g", cpus: "1", pullTimeoutMs: 1, runTimeoutMs: 1 };
  const plain = buildRunArgs({ ...base, workspace: "/a:b/c" });
  assert.ok(plain.includes("type=bind,source=/a:b/c,target=/workspace"));
  assert.ok(!plain.includes("--user"));

  const quoted = buildRunArgs({ ...base, workspace: '/a,b/"c"', user: "1000:1000" });
  assert.ok(quoted.includes('type=bind,"source=/a,b/""c""",target=/workspace'));
  assert.equal(quoted[quoted.indexOf("--user") + 1], "1000:1000");
  assert.deepEqual(quoted.slice(-3), ["img", "sleep", "infinity"]);
});
