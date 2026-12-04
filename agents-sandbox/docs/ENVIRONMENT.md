# Environment layer

The environment layer gives agents a controlled place to inspect a repository, edit files, run commands, and validate changes without operating directly on the host.

## Current scope

This proof of concept implements:

- A local CLI control plane (`agents-factory`).
- Docker sandbox leases, one container per lease, capped by `maxSandboxes`.
- Workspace bind mounts, restricted to allowed workspace roots.
- Command execution with timeouts enforced inside the container.
- Test execution (`npm test` by default, or any command).
- Structured command results.
- Lease/release state persisted in one fixed location.
- Container removal on release.
- Offline-by-default containers.
- Resource limits for memory and CPU.
- Containers that run as the host user.
- A minimal MCP stdio server (`agents-factory-mcp`) exposing sandbox tools.

## Planned

Described in earlier drafts but not implemented yet:

- Reusing idle sandboxes instead of creating a new container per lease.
- Clearing transient workspace state on release.
- Recording command history per sandbox.
- Locking the state file across processes. Requests within one process
  (e.g. one MCP server) are serialised, but a CLI and an MCP server
  changing leases at the same moment can still race.

## Intentional exclusions

The following belong to later layers and are not implemented here:

- Roadmaps, tasks, milestones, or workflow state machines.
- Agent roles, prompts, skills, or model selection.
- Code review, UI review, or approval policies.
- Browser automation.
- Remote execution or cloud sandboxes.
- Secret management.

## Sandbox lifecycle

1. An agent requests a sandbox for a project, task, and workspace.
2. The workspace is resolved with `realpath` and must be inside one of the
   allowed workspace roots. The lease is recorded as `creating`, which counts
   against `maxSandboxes`.
3. The manager pulls the image if needed (long timeout), then starts a new
   container with the workspace mounted at `/workspace`. If this fails, the
   container is force-removed and the lease is marked `failed`.
4. The lease becomes `leased`. The agent runs commands and tests through the
   control plane.
5. On release, the manager removes the container and marks the lease
   `released`. If the container is already gone, the lease is still released
   (`containerMissing: true`).

## State and configuration

State (`state.json`) and config (`config.json`) live in `$AGENTS_FACTORY_HOME`,
which defaults to `~/.agents-factory/`. The location does not depend on the
directory you run the command from.

A missing `config.json` means "use the defaults". A file that is not valid
JSON, has unknown keys, or has values of the wrong type or range is rejected
with an error naming the problem.

| Key | Default | Meaning |
| --- | --- | --- |
| `image` | `node:22-bookworm-slim` | Container image. Must provide coreutils `timeout`. |
| `maxSandboxes` | `2` | Maximum `creating` + `leased` sandboxes. |
| `commandTimeoutMs` | `120000` | Default command timeout. |
| `memory` | `"1g"` | Docker `--memory`. |
| `cpus` | `"1.0"` | Docker `--cpus`. |
| `allowedWorkspaceRoots` | directory the CLI/server started in | Absolute paths; a workspace must be inside one of them. |
| `user` | host `uid:gid` | Docker `--user`. `""` keeps the image's default user (often root). |
| `imagePullTimeoutMs` | `600000` | Timeout for `docker pull`. |
| `containerStartTimeoutMs` | `120000` | Timeout for `docker run`. |

Example:

```json
{
  "allowedWorkspaceRoots": ["/home/me/dev"],
  "maxSandboxes": 3
}
```

## CLI

```bash
agents-factory lease --project my-app --task fix-bug --workspace ~/dev/my-app
agents-factory exec --id <id> -- node -v
agents-factory exec --id <id> --timeout 60000 -- npm test --watch=false
agents-factory test --id <id>                      # runs npm test
agents-factory test --id <id> -- npm run test:unit
agents-factory release --id <id>
agents-factory list
```

Put `--` before the command whenever it has flags of its own; otherwise the
CLI tries to parse them (e.g. `exec --id X -- npm test --watch`). `--timeout`
must be a positive integer number of milliseconds.

Command results look like:

```json
{
  "exitCode": 0,
  "signal": null,
  "stdout": "…",
  "stderr": "",
  "timedOut": false,
  "outputLimitExceeded": false,
  "durationMs": 812
}
```

A command that hits its timeout is killed inside the container and reported
with `timedOut: true`, `exitCode: null` and `signal: "SIGKILL"`. Output above
10 MB stops the command and sets `outputLimitExceeded`.

## MCP server

`agents-factory-mcp` speaks JSON-RPC over stdio and exposes `sandbox_lease`,
`sandbox_exec`, `sandbox_run_tests`, `sandbox_release` and `sandbox_list`.
Tool failures come back as results with `isError: true`; protocol problems
use JSON-RPC errors (`-32700` parse error, `-32601` unknown method).

## Security defaults

- Containers run with networking disabled.
- The Docker socket is not exposed to agents.
- Workspaces are limited to the allowed roots; `..` and symlinks cannot escape them.
- Containers run as the host user, so files created in the workspace are not owned by root.
- `no-new-privileges` is set.
- Commands have a configurable timeout, enforced inside the container.
- Containers have CPU and memory limits.
- The control plane records sandbox ownership locally.

These defaults are a starting point, not a complete security boundary. Production use would require stronger isolation, audit logging, filesystem policy, secret handling, and network allowlisting.
