# Agentworkshop

Local experiments for building trustworthy AI coding-agent systems.

## Layers

- **Environment layer:** Docker-based, reusable sandboxes that give agents controlled access to files, commands, tests, and browser tooling.
- **Workflow layer:** Explicit task, validation, review, and approval processes.
- **Agent and skill layer:** Reusable agent roles, skill contracts, prompts, and policies.

## Environment-layer proof of concept

This repository includes a minimal local environment layer. It leases reusable Docker containers, executes commands inside them, and releases them for reuse or cleanup.

```bash
npm install
npm run sandbox -- lease --project my-app --workspace /absolute/path/to/my-app
npm run sandbox -- exec --id <sandbox-id> -- npm test
npm run sandbox -- release --id <sandbox-id>
```

The sandbox manager is intentionally separate from agent workflow logic. It provides the execution capabilities; a later workflow layer will decide when and in which order agents use them.

See [docs/ENVIRONMENT.md](docs/ENVIRONMENT.md) for the design and current limitations.
