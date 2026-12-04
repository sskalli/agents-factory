import { readFileSync } from "node:fs";
import { isAbsolute } from "node:path";
import { configPath as defaultConfigPath } from "./home.ts";
import type { SandboxConfig } from "./types.ts";

function hostUser(): string {
  const uid = process.getuid?.();
  const gid = process.getgid?.();
  return uid === undefined || gid === undefined ? "" : `${uid}:${gid}`;
}

export function defaultConfig(): SandboxConfig {
  return {
    image: "node:22-bookworm-slim",
    maxSandboxes: 2,
    commandTimeoutMs: 120_000,
    memory: "1g",
    cpus: "1.0",
    allowedWorkspaceRoots: [process.cwd()],
    user: hostUser(),
    imagePullTimeoutMs: 600_000,
    containerStartTimeoutMs: 120_000
  };
}

export class ConfigError extends Error {
  constructor(path: string, message: string) {
    super(`Invalid sandbox config at ${path}: ${message}`);
    this.name = "ConfigError";
  }
}

type Check = (value: unknown) => string | undefined;

const positiveInt = (max: number): Check => (value) =>
  Number.isInteger(value) && (value as number) > 0 && (value as number) <= max
    ? undefined
    : `must be an integer between 1 and ${max}`;

const matching = (pattern: RegExp, hint: string): Check => (value) =>
  typeof value === "string" && pattern.test(value) ? undefined : `must be ${hint}`;

const checks: Record<keyof SandboxConfig, Check> = {
  image: matching(/^[\w][\w.\-/:@]*$/, "a Docker image reference"),
  maxSandboxes: positiveInt(64),
  commandTimeoutMs: positiveInt(24 * 60 * 60 * 1000),
  memory: matching(/^\d+(\.\d+)?[bkmg]?$/i, 'a Docker memory size such as "1g"'),
  cpus: (value) =>
    typeof value === "string" && /^\d+(\.\d+)?$/.test(value) && Number(value) > 0
      ? undefined
      : 'must be a positive number as a string, such as "1.0"',
  allowedWorkspaceRoots: (value) =>
    Array.isArray(value) && value.length > 0 && value.every((root) => typeof root === "string" && isAbsolute(root))
      ? undefined
      : "must be a non-empty array of absolute paths",
  user: matching(/^$|^[\w.-]+(:[\w.-]+)?$/, '"uid:gid", a user name, or "" for the image default'),
  imagePullTimeoutMs: positiveInt(24 * 60 * 60 * 1000),
  containerStartTimeoutMs: positiveInt(60 * 60 * 1000)
};

/**
 * Load the config. A missing file means "use the defaults"; an unreadable,
 * malformed or invalid file throws a ConfigError naming the problem.
 */
export function loadConfig(path = defaultConfigPath()): SandboxConfig {
  let raw: string;
  try {
    raw = readFileSync(path, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return defaultConfig();
    throw new ConfigError(path, (error as Error).message);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    throw new ConfigError(path, `not valid JSON (${(error as Error).message})`);
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new ConfigError(path, "must be a JSON object");
  }

  const problems: string[] = [];
  for (const [key, value] of Object.entries(parsed)) {
    const check = checks[key as keyof SandboxConfig];
    if (!check) {
      problems.push(`unknown key "${key}"`);
      continue;
    }
    const problem = check(value);
    if (problem) problems.push(`"${key}" ${problem}`);
  }
  if (problems.length > 0) throw new ConfigError(path, problems.join("; "));

  return { ...defaultConfig(), ...(parsed as Partial<SandboxConfig>) };
}
