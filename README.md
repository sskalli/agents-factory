# Agents Factory

Local experiments for building trustworthy AI coding-agent systems.

## Monorepo structure

- [`agents-sandbox/`](./agents-sandbox) — Environment layer: controlled, reusable local execution environments for agents, including Docker sandbox lifecycle management, command execution, tests, and MCP tooling.
- [`agents-toolbox/`](./agents-toolbox) — Workflow, skill, and agent definition layer: reusable workflows, agent roles, skills, prompt templates, validation policies, and orchestration definitions.

## Architecture

`agents-sandbox` provides the execution capabilities. It is intentionally separate from workflow orchestration and agent decision-making.

`agents-toolbox` defines what agents should do, in which order, and how their work is validated or approved. It can use the sandbox capabilities exposed by `agents-sandbox`.
