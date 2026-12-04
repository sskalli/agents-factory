import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import type { SandboxLease } from "./types.ts";

const statePath = resolve(".agents-factory/state.json");

export function readLeases(): SandboxLease[] {
  if (!existsSync(statePath)) return [];
  return JSON.parse(readFileSync(statePath, "utf8")) as SandboxLease[];
}

export function writeLeases(leases: SandboxLease[]): void {
  mkdirSync(dirname(statePath), { recursive: true });
  writeFileSync(statePath, `${JSON.stringify(leases, null, 2)}\n`);
}

export function findActiveLease(id: string): SandboxLease | undefined {
  return readLeases().find((lease) => lease.id === id && lease.status === "leased");
}
