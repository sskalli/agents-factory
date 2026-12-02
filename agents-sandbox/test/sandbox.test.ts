import assert from "node:assert/strict";
import { test } from "node:test";
import { loadConfig } from "../src/config.ts";

const config = loadConfig("./test/fixtures/does-not-exist.json");

test("uses safe offline sandbox defaults", () => {
  assert.equal(config.image, "node:22-bookworm-slim");
  assert.equal(config.maxSandboxes, 2);
  assert.equal(config.memory, "1g");
  assert.equal(config.cpus, "1.0");
  assert.equal(config.commandTimeoutMs, 120_000);
});
