import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ProcessOptions, ProcessResult } from "../src/docker.ts";

export function ok(stdout = ""): ProcessResult {
  return { code: 0, signal: null, stdout, stderr: "", timedOut: false, outputLimitExceeded: false };
}

export function fail(code: number | null, stderr = "", extra: Partial<ProcessResult> = {}): ProcessResult {
  return { code, signal: null, stdout: "", stderr, timedOut: false, outputLimitExceeded: false, ...extra };
}

export const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export interface Call {
  args: string[];
  options: ProcessOptions;
}

/**
 * A fake Docker CLI. `handlers` maps the first argument (run, rm, exec, ...) to a
 * response; anything unhandled succeeds with empty output.
 */
export function fakeDocker(
  handlers: Record<string, (args: string[], options: ProcessOptions) => ProcessResult | Promise<ProcessResult>> = {}
) {
  const calls: Call[] = [];
  const executor = async (args: string[], options: ProcessOptions) => {
    calls.push({ args, options });
    const key = args[0] === "image" ? `image ${args[1]}` : args[0];
    const handler = handlers[key];
    return handler ? handler(args, options) : ok();
  };
  return { calls, executor };
}

/** A fresh AGENTS_FACTORY_HOME plus a workspace root inside it. */
export function tempHome(config: Record<string, unknown> = {}) {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "agents-factory-test-")));
  const root = join(home, "workspaces");
  const workspace = join(root, "project");
  mkdirSync(workspace, { recursive: true });
  writeFileSync(
    join(home, "config.json"),
    JSON.stringify({ allowedWorkspaceRoots: [root], maxSandboxes: 2, ...config })
  );
  process.env.AGENTS_FACTORY_HOME = home;
  return { home, root, workspace };
}
