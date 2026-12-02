import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export interface DockerRunOptions {
  image: string;
  name: string;
  workspace: string;
  memory: string;
  cpus: string;
}

export async function docker(args: string[], timeoutMs = 30_000): Promise<string> {
  const { stdout } = await execFileAsync("docker", args, {
    timeout: timeoutMs,
    maxBuffer: 10 * 1024 * 1024
  });
  return stdout.trim();
}

export async function createContainer(options: DockerRunOptions): Promise<string> {
  return docker([
    "run",
    "-d",
    "--name", options.name,
    "--network", "none",
    "--memory", options.memory,
    "--cpus", options.cpus,
    "--security-opt", "no-new-privileges",
    "-v", `${options.workspace}:/workspace:rw`,
    "-w", "/workspace",
    options.image,
    "sleep", "infinity"
  ]);
}

export async function removeContainer(name: string): Promise<void> {
  await docker(["rm", "-f", name]);
}

export async function containerExists(name: string): Promise<boolean> {
  try {
    await docker(["container", "inspect", name]);
    return true;
  } catch {
    return false;
  }
}
