# agents-sandbox

Environment layer for Agents Factory.

Provides controlled local execution environments for AI coding agents, including Docker sandbox lifecycle management, command execution, test execution, and an MCP tool interface.

## Commands

```bash
npm install
npm run build
npm run sandbox -- lease --project my-app --workspace /absolute/path/to/my-app
npm run sandbox -- exec --id <sandbox-id> -- npm test
npm run sandbox -- release --id <sandbox-id>
```

After `npm run build`, the same commands are available as the `agents-factory`
and `agents-factory-mcp` binaries.

The workspace must be inside an allowed workspace root (by default, the
directory the command starts in; note that `npm run` starts it in
`agents-sandbox/`, so set `allowedWorkspaceRoots` in the config when using the
npm scripts). State and config live in
`$AGENTS_FACTORY_HOME` (default `~/.agents-factory/`).

## Documentation

See [docs/ENVIRONMENT.md](./docs/ENVIRONMENT.md) for the design, configuration and current limitations.
