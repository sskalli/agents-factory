import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { SandboxConfig } from "./types.ts";

const defaults: SandboxConfig = {
  image: "node:22-bookworm-slim",
  maxSandboxes: 2,
  commandTimeoutMs: 120_000,
  memory: "1g",
  cpus: "1.0"
};

export function loadConfig(configPath = ".agents-factory/config.json"): SandboxConfig {
  try {
    const raw = JSON.parse(readFileSync(resolve(configPath), "utf8")) as Partial<SandboxConfig>;
    return { ...defaults, ...raw };
  } catch {
    return defaults;
  }
}
