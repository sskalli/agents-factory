import { randomUUID } from "node:crypto";
import { realpathSync, statSync } from "node:fs";
import { isAbsolute, relative, resolve, sep } from "node:path";
import { loadConfig } from "./config.ts";
import { createContainer, dockerRaw, removeContainer } from "./docker.ts";
import { readLeases, writeLeases } from "./store.ts";
import type { CommandResult, LeaseRequest, SandboxLease } from "./types.ts";

/** Extra time the docker client gets beyond the in-container timeout before it is killed. */
const CLIENT_GRACE_MS = 15_000;

// Every read-modify-write of the lease file runs through this promise chain so
// overlapping requests in one process (e.g. concurrent MCP calls) never write
// back a stale copy of the state.
let stateChain: Promise<unknown> = Promise.resolve();

export function withStateLock<T>(fn: () => T | Promise<T>): Promise<T> {
  const run = stateChain.then(fn, fn);
  stateChain = run.catch(() => undefined);
  return run;
}

/** Leases whose container is being created by this process. */
const creating = new Set<string>();

function updateLease(id: string, patch: Partial<SandboxLease>): Promise<SandboxLease> {
  return withStateLock(() => {
    const leases = readLeases();
    const lease = leases.find((item) => item.id === id);
    if (!lease) throw new Error(`Lease ${id} disappeared from the state file`);
    Object.assign(lease, patch);
    writeLeases(leases);
    return lease;
  });
}

/** Turn a project name into something valid inside a Docker container name. */
export function sanitizeProjectName(project: string): string {
  const cleaned = project
    .replace(/[^a-zA-Z0-9_.-]+/g, "-")
    .replace(/^[^a-zA-Z0-9]+/, "")
    .slice(0, 40)
    .replace(/[_.-]+$/, "");
  return cleaned || "project";
}

/**
 * Resolve a workspace to its real path and require it to be a directory under
 * one of the allowed roots. Both sides go through realpath, so `..` segments
 * and symlinks cannot escape a root.
 */
export function resolveWorkspace(workspace: string, allowedRoots: string[]): string {
  let real: string;
  try {
    real = realpathSync(resolve(workspace));
  } catch {
    throw new Error(`Workspace ${workspace} does not exist`);
  }
  if (!statSync(real).isDirectory()) throw new Error(`Workspace ${workspace} is not a directory`);

  for (const root of allowedRoots) {
    let realRoot: string;
    try {
      realRoot = realpathSync(root);
    } catch {
      continue;
    }
    const rel = relative(realRoot, real);
    if (rel === "" || (rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel))) return real;
  }
  throw new Error(`Workspace ${real} is outside the allowed workspace roots: ${allowedRoots.join(", ")}`);
}

function requireText(value: unknown, name: string): string {
  if (typeof value !== "string" || value.trim() === "") throw new Error(`${name} must be a non-empty string`);
  return value;
}

export async function leaseSandbox(request: LeaseRequest): Promise<SandboxLease> {
  const project = requireText(request.project, "project");
  const task = requireText(request.task, "task");
  const config = loadConfig();
  const workspace = resolveWorkspace(requireText(request.workspace, "workspace"), config.allowedWorkspaceRoots);

  const id = randomUUID();
  const containerName = `agents-factory-${sanitizeProjectName(project)}-${id.slice(0, 8)}`;

  // Reserve capacity before creating the container, so concurrent leases are
  // counted against maxSandboxes.
  await withStateLock(() => {
    const leases = readLeases();
    const active = leases.filter((lease) => lease.status === "leased" || lease.status === "creating");
    if (active.length >= config.maxSandboxes) {
      throw new Error(`Sandbox capacity reached (${config.maxSandboxes}). Release a sandbox first.`);
    }
    writeLeases([
      ...leases,
      { id, project, task, workspace, containerName, status: "creating", createdAt: new Date().toISOString() }
    ]);
    creating.add(id);
  });

  try {
    await createContainer({
      image: config.image,
      name: containerName,
      workspace,
      memory: config.memory,
      cpus: config.cpus,
      user: config.user || undefined,
      pullTimeoutMs: config.imagePullTimeoutMs,
      runTimeoutMs: config.containerStartTimeoutMs
    });
  } catch (error) {
    await updateLease(id, {
      status: "failed",
      error: error instanceof Error ? error.message : String(error)
    }).catch(() => undefined);
    throw error;
  } finally {
    creating.delete(id);
  }

  return updateLease(id, { status: "leased" });
}

export async function execInSandbox(id: string, command: string[], timeoutMs?: number): Promise<CommandResult> {
  if (!Array.isArray(command) || command.length === 0 || !command.every((part) => typeof part === "string")) {
    throw new Error("command must be a non-empty array of strings");
  }
  if (timeoutMs !== undefined && (!Number.isInteger(timeoutMs) || timeoutMs <= 0)) {
    throw new Error("timeoutMs must be a positive integer");
  }

  const lease = readLeases().find((item) => item.id === id && item.status === "leased");
  if (!lease) throw new Error(`No active sandbox with id ${id}`);

  const timeout = timeoutMs ?? loadConfig().commandTimeoutMs;
  const startedAt = Date.now();

  // `timeout` runs inside the container, so the command itself is killed when
  // time runs out (killing only the docker client would leave it running).
  const seconds = (timeout / 1000).toFixed(3);
  const raw = await dockerRaw(["exec", lease.containerName, "timeout", "--signal=KILL", seconds, ...command], {
    timeoutMs: timeout + CLIENT_GRACE_MS
  });
  const durationMs = Date.now() - startedAt;

  const result: CommandResult = {
    exitCode: raw.code,
    signal: raw.signal,
    stdout: raw.stdout,
    stderr: raw.stderr,
    timedOut: false,
    outputLimitExceeded: raw.outputLimitExceeded,
    durationMs
  };

  if (raw.timedOut) {
    // Backstop: the docker client hung past the in-container timeout.
    result.timedOut = true;
    result.exitCode = null;
    result.signal = "SIGKILL";
    result.stderr += "\n[agents-factory] docker exec did not return in time and was killed";
  } else if (raw.outputLimitExceeded) {
    result.exitCode = null;
    result.stderr += "\n[agents-factory] output limit exceeded; docker exec was killed";
  } else if (raw.code === 137 && durationMs >= timeout - 250) {
    // `timeout --signal=KILL` reports 128 + 9 when it had to kill the command.
    result.timedOut = true;
    result.exitCode = null;
    result.signal = "SIGKILL";
  }
  return result;
}

export function runTests(id: string, testCommand: string[] = ["npm", "test"], timeoutMs?: number): Promise<CommandResult> {
  return execInSandbox(id, testCommand, timeoutMs);
}

export function releaseSandbox(id: string): Promise<{ released: boolean; containerMissing: boolean }> {
  return withStateLock(async () => {
    const leases = readLeases();
    const lease = leases.find(
      (item) => item.id === id && (item.status === "leased" || item.status === "creating")
    );
    if (!lease) throw new Error(`No active sandbox with id ${id}`);
    if (creating.has(id)) throw new Error(`Sandbox ${id} is still being created`);

    // A container that is already gone still gets its lease released, so a
    // dead lease never holds capacity.
    const removed = await removeContainer(lease.containerName);

    lease.status = "released";
    lease.releasedAt = new Date().toISOString();
    if (!removed) lease.containerMissing = true;
    writeLeases(leases);

    return { released: true, containerMissing: !removed };
  });
}

export function listSandboxes(): SandboxLease[] {
  return readLeases();
}
