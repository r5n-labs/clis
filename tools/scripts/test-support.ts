import { afterEach } from "bun:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";

const NOT_FOUND_STATUS = 404;

type ProcessResult = { exitCode: number; stderr: string; stdout: string };
type ProcessOptions = { cwd?: string; env?: Record<string, string | undefined> };
type Publication = { access: string; "dist-tags": Record<string, string>; name: string };
type FakeRegistry = { env: Record<string, string | undefined>; publications: Publication[]; requests: string[] };
type FakeRegistryOptions = { credentials?: boolean };

export async function runProcess(command: readonly string[], options: ProcessOptions = {}): Promise<ProcessResult> {
  const child = Bun.spawn([...command], { cwd: options.cwd, env: options.env, stderr: "pipe", stdout: "pipe" });
  const [exitCode, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  return { exitCode, stderr, stdout };
}

export async function initCommittedRepository(directory: string): Promise<void> {
  await Bun.$`git init -q -b main`.cwd(directory).quiet();
  await Bun.$`git config user.email fixture@test.local`.cwd(directory).quiet();
  await Bun.$`git config user.name "Fixture Test"`.cwd(directory).quiet();
  await Bun.$`git add -A`.cwd(directory).quiet();
  await Bun.$`git -c commit.gpgsign=false commit -q -m init`.cwd(directory).quiet();
}

export function fakeRegistryFactory(): (configDirectory: string, options?: FakeRegistryOptions) => FakeRegistry {
  const servers: ReturnType<typeof Bun.serve>[] = [];
  afterEach(() => {
    for (const server of servers.splice(0)) server.stop(true);
  });
  return (configDirectory, options = {}) => {
    const publications: Publication[] = [];
    const requests: string[] = [];
    const server = Bun.serve({
      port: 0,
      async fetch(request) {
        requests.push(request.method);
        if (request.method !== "PUT") return Response.json({ error: "not_found" }, { status: NOT_FOUND_STATUS });
        publications.push((await request.json()) as Publication);
        return Response.json({ ok: true });
      },
    });
    servers.push(server);
    const npmConfig = join(configDirectory, "npmrc");
    const globalConfig = join(configDirectory, "global-npmrc");
    const credentials = options.credentials === false ? "" : `//${server.url.host}/:_authToken=test-token\n`;
    writeFileSync(npmConfig, `registry=${server.url}\n${credentials}`);
    writeFileSync(globalConfig, "");
    const env: Record<string, string | undefined> = {
      ...process.env,
      NPM_CONFIG_FETCH_RETRIES: "0",
      NPM_CONFIG_FORCE: "false",
      NPM_CONFIG_GLOBALCONFIG: globalConfig,
      NPM_CONFIG_PROVENANCE: "false",
      NPM_CONFIG_REGISTRY: String(server.url),
      NPM_CONFIG_USERCONFIG: npmConfig,
    };
    delete env.NPM_CONFIG_TAG;
    delete env.npm_config_tag;
    return { env, publications, requests };
  };
}
