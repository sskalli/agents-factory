import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { beforeEach, test } from "node:test";
import { handleMessage } from "../src/mcp.ts";
import { tempHome } from "./helpers.ts";

beforeEach(() => {
  tempHome();
});

async function call(message: unknown) {
  const response = await handleMessage(typeof message === "string" ? message : JSON.stringify(message));
  return response === null ? null : JSON.parse(response);
}

test("initialize echoes a supported protocol version", async () => {
  const response = await call({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-03-26" } });
  assert.equal(response.id, 1);
  assert.equal(response.result.protocolVersion, "2025-03-26");
  assert.equal(response.result.serverInfo.name, "agents-factory-environment");
  assert.deepEqual(response.result.capabilities, { tools: {} });
});

test("initialize falls back to the latest version for unknown ones", async () => {
  const response = await call({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "1999-01-01" } });
  assert.equal(response.result.protocolVersion, "2025-06-18");
});

test("tools/list returns the sandbox tools", async () => {
  const response = await call({ jsonrpc: "2.0", id: "a", method: "tools/list" });
  assert.equal(response.id, "a");
  assert.deepEqual(
    response.result.tools.map((tool: { name: string }) => tool.name),
    ["sandbox_lease", "sandbox_exec", "sandbox_run_tests", "sandbox_release", "sandbox_list"]
  );
});

test("notifications get no reply", async () => {
  assert.equal(await call({ jsonrpc: "2.0", method: "notifications/initialized" }), null);
  assert.equal(await call({ jsonrpc: "2.0", method: "tools/call", params: { name: "sandbox_list" } }), null);
});

test("tool failures are isError results, not JSON-RPC errors", async () => {
  const response = await call({
    jsonrpc: "2.0",
    id: 2,
    method: "tools/call",
    params: { name: "sandbox_exec", arguments: { id: "missing", command: ["ls"] } }
  });
  assert.equal(response.error, undefined);
  assert.equal(response.result.isError, true);
  assert.match(response.result.content[0].text, /No active sandbox with id missing/);
});

test("tool arguments are validated", async () => {
  const response = await call({
    jsonrpc: "2.0",
    id: 3,
    method: "tools/call",
    params: { name: "sandbox_exec", arguments: { id: "x", command: "rm -rf /" } }
  });
  assert.equal(response.result.isError, true);
  assert.match(response.result.content[0].text, /"command" must be a non-empty array of strings/);
});

test("successful tool calls return text content", async () => {
  const response = await call({ jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "sandbox_list" } });
  assert.equal(response.result.isError, undefined);
  assert.deepEqual(JSON.parse(response.result.content[0].text), []);
});

test("invalid JSON gets a -32700 parse error", async () => {
  const response = await call("{oops");
  assert.equal(response.id, null);
  assert.equal(response.error.code, -32700);
});

test("unknown methods get -32601", async () => {
  const response = await call({ jsonrpc: "2.0", id: 5, method: "resources/list" });
  assert.equal(response.error.code, -32601);
});

test("the stdio server answers requests and stays quiet for notifications", async () => {
  const server = fileURLToPath(new URL("../src/mcp-server.ts", import.meta.url));
  const child = spawn(process.execPath, [server], { stdio: ["pipe", "pipe", "inherit"], env: process.env });
  let output = "";
  child.stdout.on("data", (chunk) => (output += chunk));
  child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} })}\n`);
  child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })}\n`);
  child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list" })}\n`);
  child.stdin.end();
  await new Promise((resolve) => child.on("close", resolve));
  const lines = output.trim().split("\n").map((line) => JSON.parse(line));
  assert.deepEqual(lines.map((line) => line.id).sort(), [1, 2]);
});
