import { execInSandbox, leaseSandbox, listSandboxes, releaseSandbox, runTests } from "./sandbox.ts";

export const SUPPORTED_PROTOCOL_VERSIONS = ["2025-06-18", "2025-03-26", "2024-11-05"];
const LATEST_PROTOCOL_VERSION = SUPPORTED_PROTOCOL_VERSIONS[0];

const PARSE_ERROR = -32700;
const INVALID_REQUEST = -32600;
const METHOD_NOT_FOUND = -32601;
const INVALID_PARAMS = -32602;
const INTERNAL_ERROR = -32603;

type JsonRpcId = number | string | null;

class RpcError extends Error {
  readonly code: number;
  constructor(code: number, message: string) {
    super(message);
    this.code = code;
  }
}

export const tools = [
  {
    name: "sandbox_lease",
    description: "Lease a Docker sandbox for a project and task. The workspace must be inside an allowed workspace root.",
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
        command: { type: "array", items: { type: "string" }, minItems: 1 },
        timeoutMs: { type: "integer", minimum: 1 }
      },
      required: ["id", "command"]
    }
  },
  {
    name: "sandbox_run_tests",
    description: "Run the test command (default: npm test) inside an active sandbox.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string" },
        testCommand: { type: "array", items: { type: "string" }, minItems: 1 },
        timeoutMs: { type: "integer", minimum: 1 }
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

function str(args: Record<string, unknown>, key: string): string {
  const value = args[key];
  if (typeof value !== "string" || value === "") throw new Error(`"${key}" must be a non-empty string`);
  return value;
}

function strArray(args: Record<string, unknown>, key: string): string[] | undefined {
  const value = args[key];
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.length === 0 || !value.every((item) => typeof item === "string")) {
    throw new Error(`"${key}" must be a non-empty array of strings`);
  }
  return value;
}

function posInt(args: Record<string, unknown>, key: string): number | undefined {
  const value = args[key];
  if (value === undefined) return undefined;
  if (!Number.isInteger(value) || (value as number) <= 0) throw new Error(`"${key}" must be a positive integer`);
  return value as number;
}

async function callTool(name: string, args: Record<string, unknown>): Promise<unknown> {
  switch (name) {
    case "sandbox_lease":
      return leaseSandbox({ project: str(args, "project"), task: str(args, "task"), workspace: str(args, "workspace") });
    case "sandbox_exec": {
      const command = strArray(args, "command");
      if (!command) throw new Error('"command" is required');
      return execInSandbox(str(args, "id"), command, posInt(args, "timeoutMs"));
    }
    case "sandbox_run_tests":
      return runTests(str(args, "id"), strArray(args, "testCommand"), posInt(args, "timeoutMs"));
    case "sandbox_release":
      return releaseSandbox(str(args, "id"));
    case "sandbox_list":
      return listSandboxes();
    default:
      throw new RpcError(INVALID_PARAMS, `Unknown tool: ${name}`);
  }
}

async function dispatch(method: string, params: Record<string, unknown>): Promise<unknown> {
  switch (method) {
    case "initialize": {
      const requested = params.protocolVersion;
      return {
        protocolVersion:
          typeof requested === "string" && SUPPORTED_PROTOCOL_VERSIONS.includes(requested)
            ? requested
            : LATEST_PROTOCOL_VERSION,
        capabilities: { tools: {} },
        serverInfo: { name: "agents-factory-environment", version: "0.1.0" }
      };
    }
    case "ping":
      return {};
    case "tools/list":
      return { tools };
    case "tools/call": {
      const name = params.name;
      if (typeof name !== "string") throw new RpcError(INVALID_PARAMS, '"name" must be a string');
      const args = params.arguments ?? {};
      if (typeof args !== "object" || args === null || Array.isArray(args)) {
        throw new RpcError(INVALID_PARAMS, '"arguments" must be an object');
      }
      try {
        const output = await callTool(name, args as Record<string, unknown>);
        return { content: [{ type: "text", text: JSON.stringify(output, null, 2) }] };
      } catch (error) {
        if (error instanceof RpcError) throw error;
        // Tool failures are results the model should see, not protocol errors.
        return {
          content: [{ type: "text", text: error instanceof Error ? error.message : String(error) }],
          isError: true
        };
      }
    }
    default:
      throw new RpcError(METHOD_NOT_FOUND, `Method not found: ${method}`);
  }
}

function errorResponse(id: JsonRpcId, code: number, message: string): string {
  return JSON.stringify({ jsonrpc: "2.0", id, error: { code, message } });
}

/**
 * Handle one line of JSON-RPC input. Returns the response line, or null when
 * no response is due (notifications, blank lines).
 */
export async function handleMessage(line: string): Promise<string | null> {
  if (!line.trim()) return null;

  let message: unknown;
  try {
    message = JSON.parse(line);
  } catch {
    return errorResponse(null, PARSE_ERROR, "Parse error");
  }

  if (typeof message !== "object" || message === null || Array.isArray(message)) {
    return errorResponse(null, INVALID_REQUEST, "Invalid request");
  }
  const request = message as { id?: unknown; method?: unknown; params?: unknown };
  const isNotification = !("id" in request);
  const id: JsonRpcId =
    typeof request.id === "string" || typeof request.id === "number" ? request.id : null;

  if (typeof request.method !== "string") {
    // A response from the client, or junk; never answer those.
    return isNotification ? null : errorResponse(id, INVALID_REQUEST, "Invalid request");
  }
  if (isNotification) return null;

  const params =
    typeof request.params === "object" && request.params !== null && !Array.isArray(request.params)
      ? (request.params as Record<string, unknown>)
      : {};

  try {
    const result = await dispatch(request.method, params);
    return JSON.stringify({ jsonrpc: "2.0", id, result });
  } catch (error) {
    const code = error instanceof RpcError ? error.code : INTERNAL_ERROR;
    return errorResponse(id, code, error instanceof Error ? error.message : String(error));
  }
}
