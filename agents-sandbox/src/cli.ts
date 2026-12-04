#!/usr/bin/env node
import { parseArgs } from "node:util";
import { execInSandbox, leaseSandbox, listSandboxes, releaseSandbox, runTests } from "./sandbox.ts";

const USAGE = `Usage: agents-factory <action> [options]

  lease   [--project NAME] [--task NAME] [--workspace DIR]
  exec    --id ID [--timeout MS] -- COMMAND [ARGS...]
  test    --id ID [--timeout MS] [-- TEST COMMAND...]   (default: npm test)
  release --id ID
  list

Put "--" before commands that take flags, e.g. exec --id X -- npm test --watch`;

function parseTimeout(value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  const timeout = Number(value);
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(timeout) || timeout <= 0) {
    throw new Error(`--timeout must be a positive integer number of milliseconds, got "${value}"`);
  }
  return timeout;
}

async function main(): Promise<void> {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      project: { type: "string" },
      task: { type: "string" },
      workspace: { type: "string" },
      id: { type: "string" },
      timeout: { type: "string" },
      help: { type: "boolean", short: "h" }
    }
  });

  const [action, ...rest] = positionals;
  const print = (value: unknown) => console.log(JSON.stringify(value, null, 2));
  const requireId = () => {
    if (!values.id) throw new Error("--id is required");
    return values.id;
  };

  if (values.help) {
    console.log(USAGE);
    return;
  }

  switch (action) {
    case "lease":
      print(
        await leaseSandbox({
          project: values.project ?? "default",
          task: values.task ?? "manual",
          workspace: values.workspace ?? process.cwd()
        })
      );
      return;
    case "exec": {
      const id = requireId();
      if (rest.length === 0) throw new Error("A command is required");
      print(await execInSandbox(id, rest, parseTimeout(values.timeout)));
      return;
    }
    case "test": {
      const id = requireId();
      print(await runTests(id, rest.length > 0 ? rest : undefined, parseTimeout(values.timeout)));
      return;
    }
    case "release":
      print(await releaseSandbox(requireId()));
      return;
    case "list":
      print(listSandboxes());
      return;
    default:
      console.error(`Unknown action: ${action ?? "(none)"}`);
      console.error(USAGE);
      process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
