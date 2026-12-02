# agents-sandbox

Environment layer for Agents Factory.

Provides controlled, reusable local execution environments for AI coding agents, including Docker sandbox lifecycle management, command execution, test execution, and an MCP tool interface.

## Commands

```bash
npm install
npm run sandbox -- lease --project my-app --workspace /absolute/path/to/my-app
npm run sandbox -- exec --id <sandbox-id> -- npm test
npm run sandbox -- release --id <sandbox-id>
```

## Documentation

See [docs/ENVIRONMENT.md](./docs/ENVIRONMENT.md) for the design and current limitations.
