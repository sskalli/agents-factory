import { homedir } from "node:os";
import { join, resolve } from "node:path";

/**
 * Directory holding state and config. Resolved on every call (not at import)
 * so tests and callers can point AGENTS_FACTORY_HOME elsewhere.
 */
export function agentsFactoryHome(): string {
  const fromEnv = process.env.AGENTS_FACTORY_HOME;
  return fromEnv ? resolve(fromEnv) : join(homedir(), ".agents-factory");
}

export function statePath(): string {
  return join(agentsFactoryHome(), "state.json");
}

export function configPath(): string {
  return join(agentsFactoryHome(), "config.json");
}
