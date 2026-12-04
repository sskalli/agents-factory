#!/usr/bin/env node
import { createInterface } from "node:readline";
import { handleMessage } from "./mcp.ts";

const readline = createInterface({ input: process.stdin });

readline.on("line", (line) => {
  // Requests may run concurrently; state changes are serialised inside sandbox.ts.
  void handleMessage(line).then((response) => {
    if (response !== null) process.stdout.write(`${response}\n`);
  });
});
