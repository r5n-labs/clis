import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import * as fs from "node:fs";
import { basename, dirname, join, resolve } from "node:path";

type Release = { "dist-tags": { latest: string }; name: string; versions: Record<string, object> };
type Manifest = { name: string; optionalDependencies?: Record<string, string>; version: string };
type Manager = {
  addGlobal: string[];
  addLocal: string[][];
  bins: string;
  env: Record<string, string>;
  home: string;
  name: string;
  root: string;
};

const [scratchArgument = "", platform = "", helperArgument = "", formerTarball] = process.argv.slice(2);
const SCRATCH = fs.realpathSync(scratchArgument);
const HELPER = resolve(helperArgument);
const PROGRAM = join(SCRATCH, "binaries", `ariadne-${platform}`);
const PACKAGE = "@r5n/ariadne";
const PLATFORM_PACKAGE = `${PACKAGE}-${platform}`;
const PLATFORM_PACKAGES = "**/node_modules/@r5n/ariadne-*/package.json";
const LAUNCHER_SOURCES = resolve(import.meta.dir, "../npm");
const COMMANDS = ["ari", "ariadne"];
const FORMER_VERSION = "0.17.0";
const SELF_UPDATING_VERSION = "900.0.0";
const NEWEST_VERSION = "900.0.1";
const FORMER_RUNTIME_FLAGS = ["--no-env-file", "--config=/dev/null"];
const HOST = "127.0.0.1";
const EXECUTABLE = 0o755;
const SYSTEM_PATH = "/usr/bin:/bin";
const PATH = process.env.PATH ?? SYSTEM_PATH;
const USER_INSTALL = ["install", "--scope", "user"];
const USER_AGENT = "claude";
const INSTALL_LOG = "installs.log";
const QUESTION = "Write these changes?";
const YES = "y";
const SESSION_HOOK = "ari hook claude session-start";
const TERMINAL_SIZE = { cols: 120, rows: 40 };
const QUESTION_LIMIT_MS = 120_000;
const TAGS_REQUEST = /^-\/package\/(.+)\/dist-tags$/;

const releases: Record<string, Release> = {};
const tarballs: Record<string, string> = {};
const server = Bun.serve({
  fetch(request) {
    const path = decodeURIComponent(new URL(request.url).pathname).slice(1);
    const tarball = tarballs[path];
    if (tarball) return new Response(Bun.file(tarball));
    const tagged = releases[TAGS_REQUEST.exec(path)?.[1] ?? ""];
    if (tagged) return Response.json(tagged["dist-tags"]);
    return releases[path] ? Response.json(releases[path]) : new Response("{}", { status: 404 });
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

async function answerAtTerminal(command: string[], env: Record<string, string>): Promise<void> {
  assert.ok(env.HOME?.startsWith(`${SCRATCH}/`), `the home ${env.HOME} lies outside the test`);
  const decoder = new TextDecoder();
  let shown = "";
  let answers = 0;
  const child = Bun.spawn(command, {
    cwd: SCRATCH,
    env: { ...env, TERM: "xterm-256color" },
    terminal: {
      ...TERMINAL_SIZE,
      data(terminal, bytes) {
        shown += decoder.decode(bytes, { stream: true });
        if (answers > 0 || !shown.includes(QUESTION)) return;
        answers += 1;
        terminal.write(YES);
      },
    },
  });
  const limit = setTimeout(() => child.kill(), QUESTION_LIMIT_MS);
  const exitCode = await child.exited;
  clearTimeout(limit);
  child.terminal?.close();
  assert.equal(exitCode, 0, `${command.join(" ")} ended with ${exitCode}\n${shown}`);
  assert.equal(answers, 1, `ari did not ask "${QUESTION}"\n${shown}`);
}

async function publish(tarball: string): Promise<Manifest> {
  const manifest = JSON.parse(await run(["tar", "-xzOf", tarball, "package/package.json"], { PATH })) as Manifest;
  const { name, version } = manifest;
  const integrity = `sha512-${createHash("sha512").update(fs.readFileSync(tarball)).digest("base64")}`;
  const dist = { integrity, tarball: `${REGISTRY_URL}${basename(tarball)}` };
  tarballs[basename(tarball)] = tarball;
  const versions = { ...releases[name]?.versions, [version]: { ...manifest, dist } };
  releases[name] = { "dist-tags": { latest: version }, name, versions };
  return manifest;
}

async function pack(name: string, files: Record<string, string>): Promise<Manifest> {
  const directory = join(SCRATCH, "stand-ins", name);
  for (const [path, text] of Object.entries(files)) {
    fs.mkdirSync(dirname(join(directory, "package", path)), { recursive: true });
    fs.writeFileSync(join(directory, "package", path), text, { mode: EXECUTABLE });
  }
  if (name.startsWith("self-updating-program")) fs.copyFileSync(HELPER, join(directory, "package/bin/ariadne"));
  const tarball = join(directory, `${name}.tgz`);
  await run(["tar", "-czf", tarball, "-C", directory, "package"], { PATH });
  return publish(tarball);
}

const formerAri = () =>
  pack("former", {
    "dist/cli.js": `#!/usr/bin/env -S bun ${FORMER_RUNTIME_FLAGS.join(" ")}\nconsole.log("Ariadne ${FORMER_VERSION}");\n`,
    "package.json": JSON.stringify({
      bin: { ari: "dist/cli.js", ariadne: "dist/cli.js" },
      main: "dist/cli.js",
      name: PACKAGE,
      type: "module",
      version: FORMER_VERSION,
    }),
  });

async function nativeStandIn(name: string, version: string, program: string): Promise<void> {
  const read = (path: string) => fs.readFileSync(join(LAUNCHER_SOURCES, path), "utf8");
  const manifestOf = (path: string) => JSON.parse(read(`${path}/package.json`)) as Manifest;
  const programManifest = { ...manifestOf(`ariadne-${platform}`), version };
  await pack(`${name}-program`, { "bin/ariadne": program, "package.json": JSON.stringify(programManifest) });
  await pack(name, {
    "bin/ariadne": read("ariadne/bin/ariadne"),
    "dist/cli.js": read("ariadne/run-entry.js"),
    "package.json": JSON.stringify({
      ...manifestOf("ariadne"),
      optionalDependencies: { [PLATFORM_PACKAGE]: version },
      version,
    }),
  });
}

const NEWEST_PROGRAM = `#!/bin/sh
if [ "$1" = --version ]; then echo "Ariadne ${NEWEST_VERSION}"; exit; fi
case $HOME in '${SCRATCH}'/*) ;; *) echo "the home $HOME lies outside the test" >&2; exit 99 ;; esac
printf '%s: %s\\n' "$PWD" "$*" >> "$HOME/${INSTALL_LOG}"
exec '${PROGRAM}' "$@"
`;

function toolsOf(name: string, tools: Record<string, string>): string {
  const directory = join(SCRATCH, "tools of", name);
  fs.mkdirSync(directory, { recursive: true });
  for (const [tool, words] of Object.entries(tools))
    fs.writeFileSync(join(directory, tool), `#!/bin/sh\nexec ${words} "$@"\n`, { mode: EXECUTABLE });
  return directory;
}

function homeOf(name: string): string {
  const home = join(SCRATCH, `home of ${name}`);
  fs.mkdirSync(join(home, "tmp"), { recursive: true });
  return home;
}

function managerWithBun(home = homeOf("bun")): Manager {
  const root = join(home, ".bun");
  const bins = join(root, "bin");
  return {
    addGlobal: ["bun", "add", "-g"],
    addLocal: [
      ["bun", "add", "--linker", "hoisted"],
      ["bun", "add", "--linker", "isolated"],
    ],
    bins,
    env: {
      ARI_UPDATE_REGISTRY: REGISTRY_URL,
      BUN_CONFIG_REGISTRY: REGISTRY_URL,
      BUN_INSTALL_CACHE_DIR: join(home, "cache"),
      DO_NOT_TRACK: "1",
      HOME: home,
      PATH: [bins, toolsOf("bun", { bun: `'${process.execPath}'` }), SYSTEM_PATH].join(":"),
      TMPDIR: join(home, "tmp"),
    },
    home,
    name: "bun",
    root,
  };
}

async function managerWithNpm(home = homeOf("npm")): Promise<Manager> {
  const root = join(home, "prefix");
  const bins = join(root, "bin");
  const node = (await run(["node", "-p", "process.execPath"], process.env as Record<string, string>)).trim();
  const beside = join(dirname(node), "npm");
  const npm = fs.realpathSync(fs.existsSync(beside) ? beside : (Bun.which("npm") ?? assert.fail("npm is not on PATH")));
  return {
    addGlobal: ["npm", "install", "-g", "--no-audit", "--no-fund"],
    addLocal: [["npm", "install", "--no-audit", "--no-fund"]],
    bins,
    env: {
      HOME: home,
      npm_config_cache: join(home, "cache"),
      npm_config_globalconfig: join(home, "global npmrc"),
      npm_config_prefix: root,
      npm_config_registry: REGISTRY_URL,
      npm_config_update_notifier: "false",
      npm_config_userconfig: join(home, "user npmrc"),
      PATH: [bins, toolsOf("npm", { node: `'${node}'`, npm: `'${node}' '${npm}'` }), SYSTEM_PATH].join(":"),
      TMPDIR: join(home, "tmp"),
    },
    home,
    name: "npm",
    root,
  };
}

const withoutBun = ({ home }: Manager) => ({ HOME: home, PATH: SYSTEM_PATH });

async function formerUpdatesItself(manager: Manager, former: Manifest, latest: Manifest): Promise<void> {
  const { addGlobal, bins, home } = manager;
  const ari = join(bins, "ari");
  const env = { ...manager.env, PATH: `${manager.env.PATH}:${dirname(process.execPath)}` };
  const installed = () => JSON.parse(fs.readFileSync(join(home, ".ari/user-install.json"), "utf8"));
  await run([...addGlobal, `${PACKAGE}@${former.version}`], env);
  await answerAtTerminal([ari, ...USER_INSTALL, "--agent", USER_AGENT, "--hooks"], env);
  assert.deepEqual([installed().agents, installed().ariVersion], [[USER_AGENT], former.version]);
  await answerAtTerminal([ari, "update", "--apply"], env);
  assert.equal(await run([ari, "--version"], withoutBun(manager)), `Ariadne ${latest.version}\n`);
  assert.deepEqual([installed().agents, installed().ariVersion], [[USER_AGENT], latest.version]);
}

async function survivesUpdate(manager: Manager, former: Manifest, latest: Manifest): Promise<void> {
  const { addGlobal, bins, env, root } = manager;
  const add = (version: string) => run([...addGlobal, `${PACKAGE}@${version}`], env);
  await add(former.version);
  const entry = fs.realpathSync(join(bins, "ari"));
  assert.ok(entry.endsWith(`/node_modules/${PACKAGE}/dist/cli.js`), entry);
  const formerPath = `${dirname(process.execPath)}:${SYSTEM_PATH}`;
  assert.equal(
    await run([join(bins, "ari"), "--version"], { ...env, PATH: formerPath }),
    `Ariadne ${former.version}\n`,
  );

  await add(latest.version);
  const installed = dirname(dirname(entry));
  const answer = `Ariadne ${latest.version}\n`;
  for (const name of COMMANDS) {
    assert.equal(fs.realpathSync(join(bins, name)), join(installed, "bin/ariadne"));
    assert.equal(await run([join(bins, name), "--version"], withoutBun(manager)), answer);
  }
  assert.deepEqual(fs.readdirSync(join(installed, "dist")), ["cli.js"]);
  const programs = [...new Bun.Glob(PLATFORM_PACKAGES).scanSync({ cwd: root, dot: true })];
  assert.deepEqual(
    programs.map((path) => basename(dirname(path))),
    [`ariadne-${platform}`],
  );
  assert.equal(
    await run([process.execPath, ...FORMER_RUNTIME_FLAGS, entry, "--version"], withoutBun(manager)),
    answer,
    "an `ari run` from before the update starts the new ari",
  );
}

async function updatesItself(manager: Manager, current: Manifest): Promise<void> {
  const { addGlobal, bins, env, home, name } = manager;
  const ari = join(bins, "ari");
  const update = (seat: string, ...options: string[]) => [
    ari,
    "update",
    "own",
    SELF_UPDATING_VERSION,
    seat,
    ...options,
  ];
  const manifest = join(home, ".ari/user-install.json");
  await answerAtTerminal([ari, ...USER_INSTALL, "--agent", USER_AGENT, "--hooks"], env);
  const before = JSON.parse(fs.readFileSync(manifest, "utf8"));
  assert.deepEqual([before.agents, before.skills, before.ariVersion], [[USER_AGENT], [], current.version]);
  fs.writeFileSync(manifest, JSON.stringify({ ...before, ariVersion: SELF_UPDATING_VERSION }));

  await run([...addGlobal, `${PACKAGE}@${SELF_UPDATING_VERSION}`], env);
  const { command, latest, method } = JSON.parse(await run(update("pipe", "--dry-run", "--json"), env));
  const words = addGlobal.filter((word) => !word.startsWith("--"));
  assert.deepEqual(
    [method, latest, command],
    [name, NEWEST_VERSION, `${words.join(" ")} ${PACKAGE}@${NEWEST_VERSION}`],
  );

  await answerAtTerminal(update("terminal", "--apply"), env);
  assert.equal(await run([ari, "--version"], withoutBun(manager)), `Ariadne ${NEWEST_VERSION}\n`);
  assert.equal(fs.readFileSync(join(home, INSTALL_LOG), "utf8"), `${home}: ${USER_INSTALL.join(" ")}\n`);
  const installed = JSON.parse(fs.readFileSync(manifest, "utf8"));
  assert.deepEqual([installed.agents, installed.ariVersion], [[USER_AGENT], current.version]);
  assert.notDeepEqual(installed.skills, []);
  const settings = JSON.parse(fs.readFileSync(join(home, ".claude/settings.json"), "utf8"));
  const hooks = (settings.hooks.SessionStart as { hooks: { command: string }[] }[]).flatMap((entry) => entry.hooks);
  assert.ok(
    hooks.some(({ command }) => command.includes(SESSION_HOOK)),
    JSON.stringify(settings),
  );
}

async function survivesMove(manager: Manager, latest: Manifest): Promise<void> {
  const { addLocal, bins, env, home, root } = manager;
  const elsewhere = join(home, "moved to");
  fs.mkdirSync(elsewhere);
  for (const [index, words] of addLocal.entries()) {
    const project = join(home, `project ${index}`);
    fs.mkdirSync(project);
    fs.writeFileSync(join(project, "package.json"), JSON.stringify({ name: "project", private: true }));
    await run([...words, `${PACKAGE}@${latest.version}`], env, project);
    const moved = join(elsewhere, basename(project));
    for (const directory of [project, moved]) {
      if (directory === moved) fs.renameSync(project, moved);
      const answer = await run([join(directory, "node_modules/.bin/ari"), "--version"], withoutBun(manager));
      assert.equal(answer, `Ariadne ${latest.version}\n`, `${words.join(" ")} in ${directory}`);
    }
  }
  const movedRoot = join(elsewhere, basename(root));
  fs.renameSync(root, movedRoot);
  const answer = await run([join(movedRoot, basename(bins), "ari"), "--version"], withoutBun(manager));
  assert.equal(answer, `Ariadne ${NEWEST_VERSION}\n`, "the global installation after it moved");
}

try {
  const packed = fs.readdirSync(join(SCRATCH, "tarballs")).map((tarball) => join(SCRATCH, "tarballs", tarball));
  const former = await (formerTarball ? publish(resolve(formerTarball)) : formerAri());
  const manifests: Manifest[] = [];
  for (const tarball of packed) manifests.push(await publish(tarball));
  const latest = manifests.find(({ name }) => name === PACKAGE) ?? assert.fail(`${PACKAGE} was not packed`);
  assert.notEqual(latest.version, former.version);
  if (formerTarball) {
    for (const manager of [managerWithBun(homeOf("bun before")), await managerWithNpm(homeOf("npm before"))]) {
      await formerUpdatesItself(manager, former, latest);
      console.log(`upgrade-test: Ariadne ${former.version} updated itself with ${manager.name}`);
    }
  }
  await nativeStandIn("self-updating", SELF_UPDATING_VERSION, "");
  await nativeStandIn("newest", NEWEST_VERSION, NEWEST_PROGRAM);
  for (const manager of [managerWithBun(), await managerWithNpm()]) {
    await survivesUpdate(manager, former, latest);
    await updatesItself(manager, latest);
    await survivesMove(manager, latest);
    console.log(`upgrade-test: ${manager.name} done, from ${former.version} to ${latest.version}`);
  }
} finally {
  await server.stop(true);
}
console.log("upgrade-test: ok");
