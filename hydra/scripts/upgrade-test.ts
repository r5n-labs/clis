import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import * as fs from "node:fs";
import { dirname, join, resolve } from "node:path";

type Definition = { command: string[]; environment: Record<string, string>; path: string; text: string };
type Manifest = { name: string; version: string };
type Registry = { latest: Record<string, string>; versions: Record<string, Record<string, unknown>> };
type Installer = { bin: string; install: (spec: string) => Promise<string>; name: string };

const [scratchArgument = "", platformPackage = ""] = process.argv.slice(2);
const SCRATCH = fs.realpathSync(scratchArgument);
const FIXTURES = resolve(import.meta.dir, "../fixtures/typescript");
const PACKAGE = "@r5n/hydra";
const FORMER_VERSION = "2.0.0";
const LABEL = "org.r5nlabs.hydra";
const HOST = "127.0.0.1";
const EXECUTABLE = 0o755;
const POLL_MS = 50;
const WAIT_MS = 30_000;
const IS_MAC = process.platform === "darwin";
const KIND = IS_MAC ? "launchd" : "systemd";
const DEFINITION = IS_MAC ? /<\?xml[\s\S]*?<\/plist>\n/ : /\[Unit\][\s\S]*?WantedBy=default\.target\n/;
const DEFINITION_PATH = IS_MAC ? `Library/LaunchAgents/${LABEL}.plist` : `.config/systemd/user/${LABEL}.service`;
const PLIST_ENTITIES: Record<string, string> = { "&amp;": "&", "&gt;": ">", "&lt;": "<" };
const PLIST_ARGUMENTS = /<key>ProgramArguments<\/key>\s*<array>([\s\S]*?)<\/array>/;
const PLIST_ENVIRONMENT = /<key>EnvironmentVariables<\/key>\s*<dict>([\s\S]*?)<\/dict>/;
const PLIST_STRING = /<string>([\s\S]*?)<\/string>/g;
const PLIST_PAIR = /<key>(.*?)<\/key>\s*<string>([\s\S]*?)<\/string>/g;
const UNIT_WORD = /"((?:[^"\\]|\\.)*)"/g;

const MANAGER = `#!/bin/sh
echo "\${0##*/} $*" >> "$HOME/service.calls"
read -r main 2>/dev/null < "$HOME/service.main" || main=
case " $* " in
  *" print "*) [ -n "$main" ] || exit 113; printf 'gui/1/hydra = {\\n\\tstate = running\\n\\tpid = %s\\n}\\n' "$main" ;;
  *" show "*) echo "\${main:-0}" ;;
  *" is-active "*) [ -n "$main" ] || exit 3 ;;
  *" bootout "* | *" stop "*) [ -n "$main" ] || exit 3; kill -TERM "$main"; : > "$HOME/service.main" ;;
esac
`;
const GH = `#!/bin/sh
if [ "$1 $2" = "auth token" ]; then echo stand-in; exit; fi
echo "no network in this test" >&2
exit 1
`;
const RUN = `#!/bin/sh
echo $$ >> starts
n=0
while [ -f run.sh ] && [ $n -lt 600 ]; do sleep 0.2; n=$((n + 1)); done
`;

const registry: Registry = { latest: {}, versions: {} };
const server = Bun.serve({
  fetch(request) {
    const path = decodeURIComponent(new URL(request.url).pathname).slice(1);
    if (path.endsWith(".tgz")) return new Response(Bun.file(join(SCRATCH, "tarballs", path)));
    const versions = registry.versions[path];
    if (!versions) return new Response("{}", { status: 404 });
    return Response.json({ "dist-tags": { latest: registry.latest[path] }, name: path, versions });
  },
  hostname: HOST,
  port: 0,
});
const REGISTRY_URL = `http://${HOST}:${server.port}/`;

async function run(command: string[], env: Record<string, string>, cwd = SCRATCH): Promise<string> {
  const child = Bun.spawn(command, { cwd, env, stderr: "pipe", stdin: "ignore", stdout: "pipe" });
  const [stdout, stderr] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text()]);
  assert.equal(await child.exited, 0, `${command.join(" ")} exited ${child.exitCode}\n${stdout}${stderr}`);
  return stdout;
}

const systemEnvironment = { HOME: SCRATCH, PATH: process.env.PATH ?? "" };

async function publish(tarball: string): Promise<void> {
  const path = join(SCRATCH, "tarballs", tarball);
  const manifest = JSON.parse(await run(["tar", "-xzOf", path, "package/package.json"], systemEnvironment)) as Manifest;
  const integrity = `sha512-${createHash("sha512").update(fs.readFileSync(path)).digest("base64")}`;
  registry.versions[manifest.name] ??= {};
  const versions = registry.versions[manifest.name] ?? {};
  versions[manifest.version] = { ...manifest, dist: { integrity, tarball: `${REGISTRY_URL}${tarball}` } };
  registry.latest[manifest.name] = manifest.version;
}

async function publishFormer(): Promise<void> {
  const directory = join(SCRATCH, "former/package");
  fs.mkdirSync(join(directory, "dist"), { recursive: true });
  const manifest = { bin: { hydra: "dist/cli.js" }, files: ["dist"], name: PACKAGE, version: FORMER_VERSION };
  fs.writeFileSync(join(directory, "package.json"), JSON.stringify(manifest));
  fs.writeFileSync(join(directory, "dist/cli.js"), "#!/usr/bin/env bun\nthrow new Error('Hydra 2 still runs');\n", {
    mode: EXECUTABLE,
  });
  await run(
    ["tar", "-czf", join(SCRATCH, "tarballs/former.tgz"), "-C", dirname(directory), "package"],
    systemEnvironment,
  );
  await publish("former.tgz");
}

function installers(): Installer[] {
  const bunRoot = join(SCRATCH, "with bun");
  const npmRoot = join(SCRATCH, "with npm");
  const bunEnvironment = {
    BUN_CONFIG_REGISTRY: REGISTRY_URL,
    BUN_INSTALL: bunRoot,
    BUN_INSTALL_CACHE_DIR: join(SCRATCH, "bun cache"),
    DO_NOT_TRACK: "1",
    HOME: bunRoot,
    PATH: "/usr/bin:/bin",
  };
  const npmEnvironment = {
    ...(process.env as Record<string, string>),
    npm_config_cache: join(SCRATCH, "npm cache"),
    npm_config_globalconfig: join(SCRATCH, "global npmrc"),
    npm_config_prefix: npmRoot,
    npm_config_registry: REGISTRY_URL,
    npm_config_update_notifier: "false",
    npm_config_userconfig: join(SCRATCH, "user npmrc"),
  };
  for (const root of [bunRoot, npmRoot]) fs.mkdirSync(root);
  return [
    {
      bin: join(bunRoot, "bin/hydra"),
      install: (spec) => run([process.execPath, "add", "-g", spec], bunEnvironment),
      name: "bun",
    },
    {
      bin: join(npmRoot, "bin/hydra"),
      install: (spec) => run(["npm", "install", "-g", "--no-audit", "--no-fund", spec], npmEnvironment),
      name: "npm",
    },
  ];
}

const plain = (text: string) => text.replace(/&(amp|gt|lt);/g, (entity) => PLIST_ENTITIES[entity] ?? entity);
const unquoted = (line: string) =>
  [...line.matchAll(UNIT_WORD)].map(([, word = ""]) =>
    word.replace(/\\(.)/g, "$1").replaceAll("%%", "%").replaceAll("$$", "$"),
  );

function parsed(path: string, text: string): Definition {
  if (IS_MAC) {
    const command = [...(PLIST_ARGUMENTS.exec(text)?.[1] ?? "").matchAll(PLIST_STRING)].map(([, word = ""]) =>
      plain(word),
    );
    const pairs = [...(PLIST_ENVIRONMENT.exec(text)?.[1] ?? "").matchAll(PLIST_PAIR)];
    return {
      command,
      environment: Object.fromEntries(pairs.map(([, name, value = ""]) => [name, plain(value)])),
      path,
      text,
    };
  }
  const lines = text.split("\n");
  const command = unquoted(lines.find((line) => line.startsWith("ExecStart=")) ?? "");
  const pairs = lines
    .filter((line) => line.startsWith("Environment="))
    .map((line) => {
      const [assignment = ""] = unquoted(line);
      const at = assignment.indexOf("=");
      return [assignment.slice(0, at), assignment.slice(at + 1)];
    });
  return { command, environment: Object.fromEntries(pairs), path, text };
}

function formerDefinition(root: string, entry: string, path: string): Definition {
  const recording = fs.readFileSync(join(FIXTURES, `service-${KIND}.txt`), "utf8");
  const recorded = DEFINITION.exec(recording)?.[0] ?? assert.fail(`no definition is recorded for ${KIND}`);
  const program = IS_MAC
    ? `<string>${process.execPath}</string>\n    <string>${entry}</string>`
    : `"${process.execPath}" "${entry}"`;
  const text = recorded.replaceAll("<program>", program).replaceAll("<root>", root).replaceAll("<path>", path);
  const file = join(root, DEFINITION_PATH);
  fs.mkdirSync(dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
  return parsed(file, text);
}

function buildHome(root: string): string {
  const stand = (name: string, text: string) => fs.writeFileSync(join(root, "bin", name), text, { mode: EXECUTABLE });
  const runner = join(root, "runners/r-1");
  const url = "https://github.com/example/repo";
  fs.mkdirSync(join(root, "bin"), { recursive: true });
  fs.mkdirSync(join(root, ".hydra/supervisor"), { recursive: true });
  fs.mkdirSync(runner, { recursive: true });
  for (const name of ["launchctl", "systemctl"]) stand(name, MANAGER);
  stand("gh", GH);
  stand("curl", "#!/bin/sh\nexit 7\n");
  fs.writeFileSync(join(runner, ".runner"), JSON.stringify({ agentId: 7, agentName: "r-1", gitHubUrl: url }));
  fs.writeFileSync(join(runner, "run.sh"), RUN, { mode: EXECUTABLE });
  const profile = {
    directory: join(root, "runners"),
    name: "r",
    numberOfMachines: 1,
    os: "linux",
    provider: "github",
    url,
  };
  const record = {
    agentId: 7,
    createdAt: "2026-01-01T00:00:00.000Z",
    desired: "running",
    directory: runner,
    id: "r-1",
    name: "r-1",
    profile: "main",
    provider: "github",
    url,
  };
  fs.writeFileSync(
    join(root, ".hydra/config.json"),
    JSON.stringify({ defaultProfile: "main", profiles: { main: profile }, runners: [record] }),
  );
  return runner;
}

function readPid(directory: string): number | undefined {
  const path = join(directory, ".pid");
  return fs.existsSync(path) ? Number.parseInt(fs.readFileSync(path, "utf8"), 10) || undefined : undefined;
}

const ps = (pid: number, field: string) =>
  Bun.spawnSync(["/bin/ps", "-ww", "-o", `${field}=`, "-p", String(pid)])
    .stdout.toString()
    .trim();

async function eventually(what: string, holds: () => boolean): Promise<void> {
  const deadline = Date.now() + WAIT_MS;
  while (!holds()) {
    if (Date.now() > deadline) assert.fail(`${what}: not within ${WAIT_MS / 1000} s`);
    await Bun.sleep(POLL_MS);
  }
}

async function started(root: string, definition: Definition) {
  const [program = "", ...words] = definition.command;
  const log = fs.openSync(join(root, ".hydra/supervisor/supervisor.log"), "a");
  const child = Bun.spawn([program, ...words], {
    cwd: "/",
    env: definition.environment,
    stderr: log,
    stdin: "ignore",
    stdout: log,
  });
  fs.closeSync(log);
  fs.writeFileSync(join(root, "service.main"), `${child.pid}\n`);
  await eventually("the supervisor starts", () => readPid(join(root, ".hydra/supervisor")) !== undefined);
  return { child, supervisor: readPid(join(root, ".hydra/supervisor")) ?? 0 };
}

async function survivesUpdate({ bin, install, name }: Installer): Promise<void> {
  const root = join(SCRATCH, `home of ${name}`);
  const runner = buildHome(root);
  const running: { child: Bun.Subprocess; supervisor: number }[] = [];
  const start = async (definition: Definition) => {
    const service = await started(root, definition);
    running.push(service);
    return service;
  };
  try {
    await install(`${PACKAGE}@${FORMER_VERSION}`);
    const entry = fs.realpathSync(bin);
    assert.ok(entry.endsWith(`/node_modules/${PACKAGE}/dist/cli.js`), entry);
    const former = formerDefinition(root, entry, `${join(root, "bin")}:/usr/bin:/bin`);
    assert.deepEqual(former.command, [process.execPath, entry, "supervise", "--home", join(root, ".hydra")]);

    await install(`${PACKAGE}@latest`);
    const launcher = join(dirname(dirname(entry)), "bin/hydra");
    assert.equal(fs.realpathSync(bin), launcher);
    const hydra = (...words: string[]) => run([bin, ...words], former.environment, root);

    const first = await start(former);
    assert.notEqual(first.supervisor, first.child.pid);
    assert.equal(ps(first.supervisor, "ppid"), String(first.child.pid));
    assert.ok(ps(first.supervisor, "command").includes(`${platformPackage}/bin/hydra supervise`));
    await eventually("the runner starts", () => readPid(runner) !== undefined);
    const job = readPid(runner) ?? 0;
    assert.equal(JSON.parse(await hydra("service", "--json")).definition, "hydra-2");
    assert.match(await hydra("service"), /is that of Hydra 2[\s\S]*Run hydra service install/);

    first.child.kill("SIGTERM");
    await first.child.exited;
    assert.deepEqual([first.child.exitCode, first.child.signalCode], [0, null]);
    assert.equal(ps(first.supervisor, "pid"), "");
    assert.equal(readPid(join(root, ".hydra/supervisor")), undefined);
    assert.equal(ps(job, "pid"), String(job));

    const second = await start(former);
    await hydra("service", "install", "--yes");
    await second.child.exited;
    assert.equal(ps(second.supervisor, "pid"), "");
    const renewed = parsed(former.path, fs.readFileSync(former.path, "utf8"));
    assert.deepEqual(renewed.command, [launcher, "supervise", "--home", join(root, ".hydra")]);
    assert.equal(renewed.environment.PATH, former.environment.PATH);
    assert.equal(JSON.parse(await hydra("service", "--json")).definition, "current");

    const third = await start(renewed);
    assert.equal(third.supervisor, third.child.pid);
    assert.equal(ps(job, "pid"), String(job));
    assert.equal(fs.readFileSync(join(runner, "starts"), "utf8"), `${job}\n`);
    third.child.kill("SIGTERM");
    await third.child.exited;
    assert.equal(readPid(join(root, ".hydra/supervisor")), undefined);
    assert.equal(ps(job, "pid"), String(job));
    assert.ok(
      fs.readFileSync(join(root, "service.calls"), "utf8").includes(IS_MAC ? "launchctl bootstrap" : "enable --now"),
    );
  } catch (error) {
    const log = join(root, ".hydra/supervisor/supervisor.log");
    if (fs.existsSync(log)) console.error(fs.readFileSync(log, "utf8"));
    throw error;
  } finally {
    for (const { child, supervisor } of running) {
      if (child.exitCode === null && child.signalCode === null) child.kill("SIGTERM");
      await Promise.race([child.exited, Bun.sleep(WAIT_MS)]);
      if (ps(supervisor, "command").includes(join(root, ".hydra"))) process.kill(supervisor, "SIGKILL");
    }
    fs.rmSync(join(runner, "run.sh"), { force: true });
  }
  const job = readPid(runner);
  if (job !== undefined) await eventually("the runner ends", () => !ps(job, "command").includes("run.sh"));
}

try {
  const packed = fs.readdirSync(join(SCRATCH, "tarballs"));
  await publishFormer();
  for (const tarball of packed) await publish(tarball);
  for (const installer of installers()) {
    await survivesUpdate(installer);
    console.log(`upgrade-test: ${installer.name} done`);
  }
} finally {
  await server.stop(true);
}
console.log("upgrade-test: ok");
