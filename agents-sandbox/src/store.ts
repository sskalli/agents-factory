import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { statePath } from "./home.ts";
import type { SandboxLease } from "./types.ts";

export function readLeases(): SandboxLease[] {
  const path = statePath();
  let raw: string;
  try {
    raw = readFileSync(path, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
  const parsed: unknown = JSON.parse(raw);
  if (!Array.isArray(parsed)) throw new Error(`Sandbox state at ${path} is not a JSON array`);
  return parsed as SandboxLease[];
}

/** Write atomically (temp file + rename) so a crash never leaves a truncated file. */
export function writeLeases(leases: SandboxLease[]): void {
  const path = statePath();
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(leases, null, 2)}\n`);
  renameSync(tmp, path);
}

export function findActiveLease(id: string): SandboxLease | undefined {
  return readLeases().find((lease) => lease.id === id && lease.status === "leased");
}
