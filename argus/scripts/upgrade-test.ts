import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import * as fs from "node:fs";
import { basename, dirname, join, resolve } from "node:path";

type Installer = { install: (spec: string) => Promise<string>; name: string; root: string };
type Manifest = { name: string; version: string };
type Release = { "dist-tags": { latest: string }; name: string; versions: Record<string, object> };

const [scratchArgument = "", platform = "", formerTarball] = process.argv.slice(2);
const SCRATCH = fs.realpathSync(scratchArgument);
const RECORDING = resolve(import.meta.dir, "../fixtures/typescript/command-init.txt");
const RECORDED_CONFIG = /^--- config\.json \d+\n(\{\n[\s\S]*?\n\}\n)/m;
const PACKAGE = "@r5n/argus";
const PLATFORM_PACKAGES = "**/node_modules/@r5n/argus-*/package.json";
const STAND_IN_VERSION = "0.7.0";
const HOST = "127.0.0.1";
const EXECUTABLE = 0o755;
const SYSTEM_PATH = "/usr/bin:/bin";
const PATH = process.env.PATH ?? SYSTEM_PATH;
const PATH_WITH_BUN = `${dirname(process.execPath)}:${SYSTEM_PATH}`;
const MAX_QUESTIONS = 16;
const PATTERNS_SINCE_FORMER = ["**/*.blood"];
const JSON_INDENT = 2;
const SOURCE = "export function total(values: number[]): number {\n  return values.length;\n}\n";

const releases: Record<string, Release> = {};
const tarballs: Record<string, string> = {};
const server = Bun.serve({
  fetch(request) {
    const path = decodeURIComponent(new URL(request.url).pathname).slice(1);
    const tarball = tarballs[path];
    if (tarball) return new Response(Bun.file(tarball));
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

async function standIn(): Promise<string> {
  const directory = join(SCRATCH, "former/package");
  const config = RECORDED_CONFIG.exec(fs.readFileSync(RECORDING, "utf8"))?.[1];
  assert.ok(config, `${RECORDING} holds no configuration`);
  const bundle = `#!/usr/bin/env bun
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
const [command] = process.argv.slice(2);
if (command === "--version") console.log("Argus ${STAND_IN_VERSION}");
if (command === "config") process.stdout.write(readFileSync(".argus/config.json"));
if (command === "init") {
  mkdirSync(".argus");
  writeFileSync(".argus/config.json", ${JSON.stringify(config)});
}
`;
  const manifest = {
    bin: { argus: "dist/cli.js" },
    files: ["dist", "schema.json", "LICENSE", "THIRD_PARTY_NOTICES.md"],
    main: "dist/cli.js",
    name: PACKAGE,
    type: "module",
    version: STAND_IN_VERSION,
  };
  fs.mkdirSync(join(directory, "dist"), { recursive: true });
  fs.writeFileSync(join(directory, "package.json"), JSON.stringify(manifest));
  fs.writeFileSync(join(directory, "dist/cli.js"), bundle, { mode: EXECUTABLE });
  const tarball = join(SCRATCH, "former.tgz");
  await run(["tar", "-czf", tarball, "-C", dirname(directory), "package"], { PATH });
  return tarball;
}

function installers(): Installer[] {
  const bunRoot = join(SCRATCH, "with bun");
  const npmRoot = join(SCRATCH, "with npm");
  const bunEnvironment = {
    BUN_CONFIG_REGISTRY: REGISTRY_URL,
    BUN_INSTALL: bunRoot,
    BUN_INSTALL_CACHE_DIR: join(SCRATCH, "bun cache"),
    DO_NOT_TRACK: "1",
    HOME: SCRATCH,
    PATH: SYSTEM_PATH,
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
    { install: (spec) => run([process.execPath, "add", "-g", spec], bunEnvironment), name: "bun", root: bunRoot },
    {
      install: (spec) => run(["npm", "install", "-g", "--no-audit", "--no-fund", spec], npmEnvironment),
      name: "npm",
      root: npmRoot,
    },
  ];
}

function newProject(name: string) {
  const directory = join(SCRATCH, name);
  const file = join(directory, ".argus/config.json");
  fs.mkdirSync(directory);
  return { config: () => fs.readFileSync(file, "utf8"), directory };
}

async function survivesUpdate({ install, name, root }: Installer, former: Manifest, latest: Manifest): Promise<void> {
  const bin = join(root, "bin/argus");
  const project = newProject(`project of ${name}`);
  const formerArgus = (...words: string[]) =>
    run([bin, ...words], { HOME: SCRATCH, PATH: PATH_WITH_BUN }, project.directory);
  const argus = (words: string[], directory = project.directory) =>
    run([bin, ...words], { HOME: SCRATCH, PATH: SYSTEM_PATH }, directory);

  await install(`${PACKAGE}@${former.version}`);
  const entry = fs.realpathSync(bin);
  assert.ok(entry.endsWith(`/node_modules/${PACKAGE}/dist/cli.js`), entry);
  assert.equal(await formerArgus("--version"), `Argus ${former.version}\n`);
  await formerArgus("init");
  const written = project.config();
  const printed = await formerArgus("config");

  await install(`${PACKAGE}@latest`);
  const installed = dirname(dirname(entry));
  assert.equal(fs.realpathSync(bin), join(installed, "bin/argus"));
  assert.equal(fs.existsSync(join(installed, "dist")), false);
  const platformPackages = [...new Bun.Glob(PLATFORM_PACKAGES).scanSync({ cwd: root })];
  assert.deepEqual(
    platformPackages.map((path) => basename(dirname(path))),
    [`argus-${platform}`],
  );
  for (const directory of [installed, dirname(join(root, platformPackages[0] ?? ""))])
    assert.ok(fs.existsSync(join(directory, "THIRD_PARTY_NOTICES.md")), directory);

  assert.equal(await argus(["--version"]), `Argus ${latest.version}\n`);
  assert.match(await argus(["--help"]), /^Usage:\n {2}argus \[command\] \[options\]$/m);
  assert.equal(JSON.parse(await argus(["--help", "--json"])).version, latest.version);

  assert.equal(await argus(["config"]), printed);
  assert.equal(project.config(), written);
  await argus(["config", "set", "maxQuestions", String(MAX_QUESTIONS)]);
  assert.deepEqual(JSON.parse(project.config()), { ...JSON.parse(written), maxQuestions: MAX_QUESTIONS });

  fs.writeFileSync(join(project.directory, "total.ts"), SOURCE);
  const plan = JSON.parse(await argus(["run", "--dry-run", "--json"]));
  assert.deepEqual([plan.summary.files, plan.summary.pending, plan.skipped], [1, 1, []]);

  const fresh = newProject(`fresh project of ${name}`);
  await argus(["init"], fresh.directory);
  const formerConfig = JSON.parse(written) as { include: string[] };
  const expected = { ...formerConfig, include: [...formerConfig.include, ...PATTERNS_SINCE_FORMER] };
  assert.equal(fresh.config(), `${JSON.stringify(expected, null, JSON_INDENT)}\n`);
}

try {
  const packed = fs.readdirSync(join(SCRATCH, "tarballs")).map((tarball) => join(SCRATCH, "tarballs", tarball));
  const former = await publish(formerTarball ? resolve(formerTarball) : await standIn());
  const manifests = await Promise.all(packed.map(publish));
  const latest = manifests.find(({ name }) => name === PACKAGE) ?? assert.fail(`${PACKAGE} was not packed`);
  assert.notEqual(latest.version, former.version);
  for (const installer of installers()) {
    await survivesUpdate(installer, former, latest);
    console.log(`upgrade-test: ${installer.name} done, from ${former.version} to ${latest.version}`);
  }
} finally {
  await server.stop(true);
}
console.log("upgrade-test: ok");
