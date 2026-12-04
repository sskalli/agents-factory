#!/usr/bin/env node
import { parseArgs } from "node:util";
import { execInSandbox, leaseSandbox, listSandboxes, releaseSandbox, runTests } from "./sandbox.ts";

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    project: { type: "string" },
    task: { type: "string" },
    workspace: { type: "string" },
    id: { type: "string" },
    timeout: { type: "string" }
  }
});

const [action] = positionals;

async function main(): Promise<void> {
  if (action === "lease") {
    const lease = await leaseSandbox({
      project: values.project ?? "default",
      task: values.task ?? "manual",
      workspace: values.workspace ?? process.cwd()
    });
    console.log(JSON.stringify(lease, null, 2));
    return;
  }

  if (action === "exec") {
    if (!values.id) throw new Error("--id is required");
    const command = positionals.slice(1);
    if (command.length === 0) throw new Error("A command is required");
    const result = await execInSandbox(
      values.id,
      command,
      values.timeout ? Number(values.timeout) : undefined
    );
    console.log(JSON.stringify(result, null, 2));
    return;
  }

  if (action === "test") {
    if (!values.id) throw new Error("--id is required");
    const result = await runTests(values.id);
    console.log(JSON.stringify(result, null, 2));
    return;
  }

  if (action === "release") {
    if (!values.id) throw new Error("--id is required");
    console.log(JSON.stringify(await releaseSandbox(values.id), null, 2));
    return;
  }

  if (action === "list") {
    console.log(JSON.stringify(listSandboxes(), null, 2));
    return;
  }

  console.error(`Unknown action: ${action ?? "(none)"}`);
  console.error("Usage: agents-factory <lease|exec|test|release|list> [options]");
  process.exitCode = 1;
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
