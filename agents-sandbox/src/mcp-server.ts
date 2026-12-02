#!/usr/bin/env node
import { createInterface } from "node:readline";
import { execInSandbox, leaseSandbox, listSandboxes, releaseSandbox, runTests } from "./sandbox.ts";

interface JsonRpcRequest {
  jsonrpc: "2.0";
  id?: number | string;
  method: string;
  params?: Record<string, unknown>;
}

const tools = [
  {
    name: "sandbox_lease",
    description: "Lease a Docker sandbox for a project and task.",
    inputSchema: {
      type: "object",
      properties: {
        project: { type: "string" },
        task: { type: "string" },
        workspace: { type: "string" }
      },
      required: ["project", "task", "workspace"]
    }
  },
  {
    name: "sandbox_exec",
    description: "Run a command inside an active sandbox.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string" },
        command: { type: "array", items: { type: "string" } },
        timeoutMs: { type: "number" }
      },
      required: ["id", "command"]
    }
  },
  {
    name: "sandbox_run_tests",
    description: "Run the configured test command inside an active sandbox.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string" },
        testCommand: { type: "array", items: { type: "string" } }
      },
      required: ["id"]
    }
  },
  {
    name: "sandbox_release",
    description: "Release and clean up a sandbox.",
    inputSchema: {
      type: "object",
      properties: { id: { type: "string" } },
      required: ["id"]
    }
  },
  {
    name: "sandbox_list",
    description: "List known sandbox leases.",
    inputSchema: { type: "object", properties: {} }
  }
];

async function callTool(name: string, args: Record<string, unknown>): Promise<unknown> {
  switch (name) {
    case "sandbox_lease":
      return leaseSandbox(args as never);
    case "sandbox_exec":
      return execInSandbox(
        String(args.id),
        args.command as string[],
        typeof args.timeoutMs === "number" ? args.timeoutMs : undefined
      );
    case "sandbox_run_tests":
      return runTests(String(args.id), (args.testCommand as string[] | undefined) ?? ["npm", "test"]);
    case "sandbox_release":
      return releaseSandbox(String(args.id));
    case "sandbox_list":
      return listSandboxes();
    default:
      throw new Error(`Unknown tool: ${name}`);
  }
}

const readline = createInterface({ input: process.stdin });

readline.on("line", async (line) => {
  if (!line.trim()) return;

  let request: JsonRpcRequest;
  try {
    request = JSON.parse(line) as JsonRpcRequest;
  } catch {
    return;
  }

  try {
    let result: unknown;

    if (request.method === "initialize") {
      result = {
        protocolVersion: "2025-06-18",
        capabilities: { tools: {} },
        serverInfo: { name: "agents-factory-environment", version: "0.1.0" }
      };
    } else if (request.method === "tools/list") {
      result = { tools };
    } else if (request.method === "tools/call") {
      const name = String(request.params?.name ?? "");
      const args = (request.params?.arguments ?? {}) as Record<string, unknown>;
      result = { content: [{ type: "text", text: JSON.stringify(await callTool(name, args), null, 2) }] };
    } else {
      throw new Error(`Unsupported method: ${request.method}`);
    }

    process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", id: request.id, result })}\n`);
  } catch (error) {
    process.stdout.write(`${JSON.stringify({
      jsonrpc: "2.0",
      id: request.id,
      error: { code: -32603, message: error instanceof Error ? error.message : String(error) }
    })}\n`);
  }
});
