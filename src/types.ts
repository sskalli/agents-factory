export type SandboxStatus = "leased" | "released";

export interface SandboxConfig {
  image: string;
  maxSandboxes: number;
  commandTimeoutMs: number;
  memory: string;
  cpus: string;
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
}

export interface CommandResult {
  exitCode: number;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  durationMs: number;
}

export interface LeaseRequest {
  project: string;
  task: string;
  workspace: string;
}
