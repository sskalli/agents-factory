import { randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { isAbsolute, resolve } from "node:path";
import { loadConfig } from "./config.ts";
import { createContainer, removeContainer } from "./docker.ts";
import { findActiveLease, readLeases, writeLeases } from "./store.ts";
import type { CommandResult, LeaseRequest, SandboxLease } from "./types.ts";

const execFileAsync = promisify(execFile);

export async function leaseSandbox(request: LeaseRequest): Promise<SandboxLease> {
  const config = loadConfig();
  const workspace = isAbsolute(request.workspace)
    ? request.workspace
    : resolve(request.workspace);

  if (!request.project || !request.task) {
    throw new Error("project and task are required");
  }

  const leases = readLeases();
  const active = leases.filter((lease) => lease.status === "leased");

  if (active.length >= config.maxSandboxes) {
    throw new Error(`Sandbox capacity reached (${config.maxSandboxes}). Release a sandbox first.`);
  }

  const id = randomUUID();
  const containerName = `agents-factory-${request.project}-${id.slice(0, 8)}`;

  await createContainer({
    image: config.image,
    name: containerName,
    workspace,
    memory: config.memory,
    cpus: config.cpus
  });

  const lease: SandboxLease = {
    id,
    project: request.project,
    task: request.task,
    workspace,
    containerName,
    status: "leased",
    createdAt: new Date().toISOString()
  };

  writeLeases([...leases, lease]);
  return lease;
}

export async function execInSandbox(
  id: string,
  command: string[],
  timeoutMs?: number
): Promise<CommandResult> {
  const lease = findActiveLease(id);
  if (!lease) throw new Error(`No active sandbox with id ${id}`);

  const config = loadConfig();
  const timeout = timeoutMs ?? config.commandTimeoutMs;
  const startedAt = Date.now();

  try {
    const { stdout, stderr } = await execFileAsync(
      "docker",
      ["exec", lease.containerName, ...command],
      { timeout, maxBuffer: 10 * 1024 * 1024 }
    );

    return {
      exitCode: 0,
      stdout,
      stderr,
      timedOut: false,
      durationMs: Date.now() - startedAt
    };
  } catch (error) {
    const failure = error as NodeJS.ErrnoException & {
      code?: number | string;
      stdout?: string;
      stderr?: string;
      killed?: boolean;
    };

    return {
      exitCode: typeof failure.code === "number" ? failure.code : 1,
      stdout: failure.stdout ?? "",
      stderr: failure.stderr ?? String(error),
      timedOut: Boolean(failure.killed),
      durationMs: Date.now() - startedAt
    };
  }
}

export async function runTests(id: string, testCommand: string[] = ["npm", "test"]): Promise<CommandResult> {
  return execInSandbox(id, testCommand);
}

export async function releaseSandbox(id: string): Promise<{ released: boolean }> {
  const leases = readLeases();
  const lease = leases.find((item) => item.id === id && item.status === "leased");

  if (!lease) throw new Error(`No active sandbox with id ${id}`);

  await removeContainer(lease.containerName);

  lease.status = "released";
  lease.releasedAt = new Date().toISOString();
  writeLeases(leases);

  return { released: true };
}

export function listSandboxes(): SandboxLease[] {
  return readLeases();
}
