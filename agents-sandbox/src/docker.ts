import { spawn } from "node:child_process";

export interface ProcessResult {
  /** Exit code, or null when the process was terminated by a signal. */
  code: number | null;
  signal: NodeJS.Signals | null;
  stdout: string;
  stderr: string;
  /** The client-side timeout fired and the process was killed. */
  timedOut: boolean;
  /** Output went over maxBuffer and the process was killed. */
  outputLimitExceeded: boolean;
}

export interface ProcessOptions {
  timeoutMs: number;
  maxBuffer?: number;
}

export type DockerExecutor = (args: string[], options: ProcessOptions) => Promise<ProcessResult>;

const DEFAULT_MAX_BUFFER = 10 * 1024 * 1024;

/**
 * Run a process without a shell and report how it ended, without throwing for
 * non-zero exits, timeouts or output overflow. Rejects only if the process
 * could not be started (e.g. the binary is missing).
 */
export function runProcess(command: string, args: string[], options: ProcessOptions): Promise<ProcessResult> {
  const maxBuffer = options.maxBuffer ?? DEFAULT_MAX_BUFFER;

  return new Promise((resolvePromise, reject) => {
    const child = spawn(command, args, { stdio: ["ignore", "pipe", "pipe"] });
    const stdout: Buffer[] = [];
    const stderr: Buffer[] = [];
    let size = 0;
    let timedOut = false;
    let outputLimitExceeded = false;

    const collect = (target: Buffer[]) => (chunk: Buffer) => {
      if (outputLimitExceeded) return;
      size += chunk.length;
      if (size > maxBuffer) {
        outputLimitExceeded = true;
        child.kill("SIGKILL");
        return;
      }
      target.push(chunk);
    };
    child.stdout.on("data", collect(stdout));
    child.stderr.on("data", collect(stderr));

    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL");
    }, options.timeoutMs);

    child.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on("close", (code, signal) => {
      clearTimeout(timer);
      resolvePromise({
        code,
        signal,
        stdout: Buffer.concat(stdout).toString("utf8"),
        stderr: Buffer.concat(stderr).toString("utf8"),
        timedOut,
        outputLimitExceeded
      });
    });
  });
}

const defaultExecutor: DockerExecutor = (args, options) => runProcess("docker", args, options);
let executor: DockerExecutor = defaultExecutor;

/** Replace the Docker executor (for tests). Pass undefined to restore the real one. */
export function setDockerExecutor(next: DockerExecutor | undefined): void {
  executor = next ?? defaultExecutor;
}

export function dockerRaw(args: string[], options: ProcessOptions): Promise<ProcessResult> {
  return executor(args, options);
}

export class DockerError extends Error {
  readonly result: ProcessResult;
  constructor(args: string[], result: ProcessResult) {
    const reason = result.timedOut
      ? "timed out"
      : result.outputLimitExceeded
        ? "produced too much output"
        : result.code === null
          ? `was killed by ${result.signal ?? "a signal"}`
          : `exited with code ${result.code}`;
    const detail = result.stderr.trim() || result.stdout.trim();
    super(`docker ${args[0]} ${reason}${detail ? `: ${detail}` : ""}`);
    this.name = "DockerError";
    this.result = result;
  }
}

/** Run a Docker command and return trimmed stdout; throws DockerError on any failure. */
export async function docker(args: string[], timeoutMs = 30_000): Promise<string> {
  const result = await executor(args, { timeoutMs });
  if (result.code !== 0 || result.timedOut || result.outputLimitExceeded) {
    throw new DockerError(args, result);
  }
  return result.stdout.trim();
}

export interface DockerRunOptions {
  image: string;
  name: string;
  workspace: string;
  memory: string;
  cpus: string;
  /** "uid:gid" to run as, or undefined to use the image's default user. */
  user?: string;
  pullTimeoutMs: number;
  runTimeoutMs: number;
}

/** Quote one field of a --mount value (CSV syntax) so commas and quotes in paths survive. */
function mountField(field: string): string {
  return /[",]/.test(field) ? `"${field.replaceAll('"', '""')}"` : field;
}

export function buildRunArgs(options: DockerRunOptions): string[] {
  const args = [
    "run",
    "-d",
    "--name", options.name,
    "--network", "none",
    "--memory", options.memory,
    "--cpus", options.cpus,
    "--security-opt", "no-new-privileges",
    "--mount", ["type=bind", mountField(`source=${options.workspace}`), "target=/workspace"].join(","),
    "-w", "/workspace"
  ];
  if (options.user) {
    // An arbitrary uid has no home directory in the image; give tools like npm a writable one.
    args.push("--user", options.user, "-e", "HOME=/tmp");
  }
  args.push(options.image, "sleep", "infinity");
  return args;
}

export async function ensureImage(image: string, pullTimeoutMs: number): Promise<void> {
  const inspect = await executor(["image", "inspect", "--format", "{{.Id}}", image], { timeoutMs: 30_000 });
  if (inspect.code === 0) return;
  await docker(["pull", image], pullTimeoutMs);
}

/**
 * Create the sandbox container. The image is pulled first with its own long
 * timeout; if anything fails after that point the container is force-removed
 * so a killed `docker run` client cannot leave an untracked container behind.
 */
export async function createContainer(options: DockerRunOptions): Promise<string> {
  await ensureImage(options.image, options.pullTimeoutMs);
  try {
    return await docker(buildRunArgs(options), options.runTimeoutMs);
  } catch (error) {
    await executor(["rm", "-f", options.name], { timeoutMs: 30_000 }).catch(() => undefined);
    throw error;
  }
}

/**
 * Force-remove a container. Returns false if the container was already gone.
 */
export async function removeContainer(name: string): Promise<boolean> {
  const result = await executor(["rm", "-f", name], { timeoutMs: 30_000 });
  if (result.code === 0 && !result.timedOut) return true;
  if (/no such container/i.test(result.stderr)) return false;
  throw new DockerError(["rm", "-f", name], result);
}
