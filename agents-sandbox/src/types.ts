export type SandboxStatus = "creating" | "leased" | "released" | "failed";

export interface SandboxConfig {
  image: string;
  maxSandboxes: number;
  commandTimeoutMs: number;
  memory: string;
  cpus: string;
  /** Absolute directories a workspace must live under. Defaults to the directory the process started in. */
  allowedWorkspaceRoots: string[];
  /** "uid:gid" for the container user. Defaults to the host user; "" keeps the image's default user. */
  user: string;
  /** Timeout for pulling the image on first use. */
  imagePullTimeoutMs: number;
  /** Timeout for `docker run`. */
  containerStartTimeoutMs: number;
}

export interface SandboxLease {
  id: string;
  project: string;
  task: string;
  workspace: string;
  containerName: string;
  status: SandboxStatus;
  createdAt: string;
  releasedAt?: string;
  /** Set when release found the container already removed. */
  containerMissing?: boolean;
  /** Set when creation failed. */
  error?: string;
}

export interface CommandResult {
  /** Exit code of the command, or null if it was killed by a signal. */
  exitCode: number | null;
  /** Signal that ended the command (e.g. "SIGKILL" on timeout), if any. */
  signal: string | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  /** Output exceeded the buffer limit and the command was stopped. */
  outputLimitExceeded: boolean;
  durationMs: number;
}

export interface LeaseRequest {
  project: string;
  task: string;
  workspace: string;
}
