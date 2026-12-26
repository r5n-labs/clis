import fs from "node:fs";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import "./reference-network";

const HYDRA_SOURCE = "packages/hydra/src";
const STAGING_SUFFIX = /(\.github-[\d.]+-)\w+/g;
const CREATED = 201;
const NO_CONTENT = 204;
const NOT_FOUND = 404;
const UNREACHABLE = { HYDRA_DISCORD_API_URL: "http://127.0.0.1:9", HYDRA_GITHUB_API_URL: "http://127.0.0.1:9" };
const root = process.cwd();
const [checkout = "", asked = "", ...given] = process.argv.slice(2);

export type Query = () => Promise<string> | string;
export type CliRun = { exitCode: number; stderr: string; stdout: string };

export const query = asked;
export const inputs = given;
export const load = (path: string) => import(join(checkout, path));
export const loadSource = (path: string) => load(join(HYDRA_SOURCE, path));
export const input = (index: number) => JSON.parse(inputs[index] ?? "null");
export const here = () => root;
export const plain = (text: string) =>
  text.replaceAll(fs.realpathSync(root), "<root>").replaceAll(root, "<root>").replace(STAGING_SUFFIX, "$1<random>");
export const TOOLS_PATH = "/usr/bin:/bin";
export const CLI_ENTRY = join(checkout, HYDRA_SOURCE, "cli.ts");

export function tagged(error: unknown): string {
  const { _tag, hint, message } = error as { _tag?: string; hint?: string; message: string };
  return plain(JSON.stringify([_tag ?? "Error", message, hint ?? ""]));
}

export function takeText(path: string): string {
  const file = join(root, path);
  const text = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
  fs.rmSync(file, { force: true });
  return plain(text);
}

const guard = join(import.meta.dir, "../.build/guard");

export function fixturePath(): string {
  for (const tool of ["launchctl", "systemctl"]) {
    if (!fs.existsSync(join(guard, tool))) throw new Error(`No stand-in for ${tool} in ${guard}`);
  }
  if (fs.realpathSync(homedir()) !== fs.realpathSync(root)) throw new Error("HOME is not the directory of the test");
  return `${join(root, "bin")}:${guard}:${TOOLS_PATH}`;
}

export function guardedPath(): string {
  fixturePath();
  return `${join(root, "bin")}:${guard}:${join(root, "tools")}`;
}

export function useStandIns(port: number | undefined): void {
  process.env.PATH = fixturePath();
  process.env.HYDRA_GITHUB_API_URL = `http://127.0.0.1:${port}`;
}

export async function runCli(args: readonly string[], env: Record<string, string> = {}): Promise<CliRun> {
  const guards = ["reference-network.ts", ...(env.HYDRA_REFERENCE_PLATFORM ? ["reference-platform.ts"] : [])];
  const preload = guards.flatMap((name) => ["--preload", join(import.meta.dir, name)]);
  const child = Bun.spawn([process.execPath, "--no-env-file", "--config=/dev/null", ...preload, CLI_ENTRY, ...args], {
    cwd: process.cwd(),
    env: { HOME: root, PATH: fixturePath(), ...UNREACHABLE, ...env },
    stderr: "pipe",
    stdin: "ignore",
    stdout: "pipe",
  });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  return { exitCode, stderr, stdout };
}

export function serveFiles() {
  return Bun.serve({
    fetch(request) {
      const { pathname, search } = new URL(request.url);
      fs.appendFileSync(join(root, "requests"), `${request.method} ${pathname}${search}\n`);
      const file = join(root, "api", basename(pathname));
      if (request.method === "DELETE") return deletion(file);
      if (!fs.existsSync(file)) return Response.json({ message: "Not Found" }, { status: NOT_FOUND });
      return new Response(fs.readFileSync(file), { status: request.method === "POST" ? CREATED : 200 });
    },
    hostname: "127.0.0.1",
    port: 0,
  });
}

function deletion(file: string): Response {
  const refusal = `${file}.delete`;
  if (!fs.existsSync(refusal)) return new Response(null, { status: NO_CONTENT });
  return Response.json({ message: "Refused" }, { status: Number(fs.readFileSync(refusal, "utf8")) });
}
