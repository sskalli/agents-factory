# Environment layer

The environment layer gives agents a controlled place to inspect a repository, edit files, run commands, and validate changes without operating directly on the host.

## Current scope

This proof of concept implements:

- A local CLI control plane.
- Reusable Docker sandbox leases.
- Project-scoped workspace mounts.
- Command execution with timeouts.
- Test execution.
- Structured command results.
- Lease/release state persisted locally.
- Cleanup on release.
- Offline-by-default containers.
- Resource limits for memory and CPU.
- A minimal MCP stdio server exposing sandbox tools.

## Intentional exclusions

The following belong to later layers and are not implemented here:

- Roadmaps, tasks, milestones, or workflow state machines.
- Agent roles, prompts, skills, or model selection.
- Code review, UI review, or approval policies.
- Browser automation.
- Remote execution or cloud sandboxes.
- Secret management.

## Sandbox lifecycle

1. An agent requests a sandbox for a project and task.
2. The manager reuses an idle sandbox when possible, or creates one from the configured image.
3. The project workspace is mounted into the container.
4. The agent runs commands through the control plane.
5. On release, the manager stops and removes the container, then clears transient workspace state.

## Security defaults

- Containers run with networking disabled.
- The Docker socket is not exposed to agents.
- Commands have a configurable timeout.
- Containers have CPU and memory limits.
- The control plane records sandbox ownership and command history locally.

These defaults are a starting point, not a complete security boundary. Production use would require stronger isolation, audit logging, filesystem policy, secret handling, and network allowlisting.
