# Agentworkshop

Local experiments for building trustworthy AI coding-agent systems.

## Monorepo structure

- [`agents-sandbox/`](./agents-sandbox) — Environment layer: controlled, reusable local execution environments for agents, including Docker sandbox lifecycle management, command execution, tests, and MCP tooling.
- [`agents-toolbox/`](./agents-toolbox) — Workflow, skill, and agent definition layer: reusable workflows, agent roles, skills, prompt templates, validation policies, and orchestration definitions.

## Architecture

`agents-sandbox` provides the execution capabilities. It is intentionally separate from workflow orchestration and agent decision-making.

`agents-toolbox` defines what agents should do, in which order, and how their work is validated or approved. It can use the sandbox capabilities exposed by `agents-sandbox`.

## Environment-layer proof of concept

`agents-sandbox` includes a minimal local environment layer. It leases reusable Docker containers, executes commands inside them, and releases them for reuse or cleanup.

```bash
npm install
npm run sandbox -- lease --project my-app --workspace /absolute/path/to/my-app
npm run sandbox -- exec --id <sandbox-id> -- npm test
npm run sandbox -- release --id <sandbox-id>
```

The sandbox manager is intentionally separate from agent workflow logic. It provides the execution capabilities; a later workflow layer will decide when and in which order agents use them.

See [`agents-sandbox/docs/ENVIRONMENT.md`](./agents-sandbox/docs/ENVIRONMENT.md) for the design and current limitations.
