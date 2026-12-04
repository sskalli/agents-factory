import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { ConfigError, loadConfig } from "../src/config.ts";
import { agentsFactoryHome, statePath } from "../src/home.ts";

const dir = mkdtempSync(join(tmpdir(), "agents-factory-config-"));

test("missing config falls back to safe offline defaults", () => {
  const config = loadConfig(join(dir, "does-not-exist.json"));
  assert.equal(config.image, "node:22-bookworm-slim");
  assert.equal(config.maxSandboxes, 2);
  assert.equal(config.memory, "1g");
  assert.equal(config.cpus, "1.0");
  assert.equal(config.commandTimeoutMs, 120_000);
  assert.deepEqual(config.allowedWorkspaceRoots, [process.cwd()]);
  if (process.getuid) assert.equal(config.user, `${process.getuid()}:${process.getgid!()}`);
});

test("malformed JSON throws a clear ConfigError", () => {
  const path = join(dir, "bad.json");
  writeFileSync(path, "{ not json");
  assert.throws(() => loadConfig(path), (error: Error) => {
    assert.ok(error instanceof ConfigError);
    assert.match(error.message, /bad\.json/);
    assert.match(error.message, /not valid JSON/);
    return true;
  });
});

test("invalid types, ranges and unknown keys are rejected", () => {
  const path = join(dir, "invalid.json");
  writeFileSync(
    path,
    JSON.stringify({ maxSandboxes: 0, memory: 5, allowedWorkspaceRoots: ["relative/path"], imge: "typo" })
  );
  assert.throws(() => loadConfig(path), (error: Error) => {
    assert.match(error.message, /"maxSandboxes"/);
    assert.match(error.message, /"memory"/);
    assert.match(error.message, /"allowedWorkspaceRoots"/);
    assert.match(error.message, /unknown key "imge"/);
    return true;
  });
});

test("valid values override the defaults", () => {
  const path = join(dir, "good.json");
  writeFileSync(path, JSON.stringify({ maxSandboxes: 4, user: "" }));
  const config = loadConfig(path);
  assert.equal(config.maxSandboxes, 4);
  assert.equal(config.user, "");
  assert.equal(config.image, "node:22-bookworm-slim");
});

test("AGENTS_FACTORY_HOME is resolved lazily, defaulting to ~/.agents-factory", () => {
  const previous = process.env.AGENTS_FACTORY_HOME;
  try {
    delete process.env.AGENTS_FACTORY_HOME;
    assert.equal(agentsFactoryHome(), join(homedir(), ".agents-factory"));
    process.env.AGENTS_FACTORY_HOME = dir;
    assert.equal(statePath(), join(dir, "state.json"));
    writeFileSync(join(dir, "config.json"), JSON.stringify({ maxSandboxes: 7 }));
    assert.equal(loadConfig().maxSandboxes, 7);
  } finally {
    if (previous === undefined) delete process.env.AGENTS_FACTORY_HOME;
    else process.env.AGENTS_FACTORY_HOME = previous;
  }
});
