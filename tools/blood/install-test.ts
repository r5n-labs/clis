import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import * as fs from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";

type Manifest = { bin?: Record<string, string>; name: string; version: string };
type Release = { "dist-tags": { latest: string }; name: string; versions: Record<string, object> };
type Installer = { env: Record<string, string>; install: string[]; name: string };
type Result = { exitCode: number; stderr: string; stdout: string };

const [tarballDirectory] = process.argv.slice(2);
assert.ok(tarballDirectory, "usage: bun tools/blood/install-test.ts <directory of pack-stand-ins.sh>");
const TARBALLS = resolve(tarballDirectory);
const REPOSITORY_ROOT = resolve(import.meta.dir, "../..");
const PLATFORMS = ["darwin-arm64", "linux-arm64", "linux-x64"];
const PLATFORM = `${process.platform}-${process.arch}`;
const REPORTS = /^reports="?(.*?)"?$/m;
const HOST = "127.0.0.1";
const SYSTEM_PATH = "/usr/bin:/bin";
const WORDS = ["run", "two words", "", "--json"];
const STAND_IN_EXIT_CODE = 7;

const scratch = fs.realpathSync(fs.mkdtempSync(join(tmpdir(), "r5n install.")));
const releases: Record<string, Release> = {};
const server = Bun.serve({
  fetch(request) {
    const path = decodeURIComponent(new URL(request.url).pathname).slice(1);
    if (releases[path]) return Response.json(releases[path]);
    const tarball = Bun.file(join(TARBALLS, basename(path)));
    return path.endsWith(".tgz") ? new Response(tarball) : new Response("{}", { status: 404 });
  },
  hostname: HOST,
  port: 0,
});
const REGISTRY_URL = `http://${HOST}:${server.port}/`;

async function run(command: string[], env: Record<string, string>, cwd: string): Promise<Result> {
  const child = Bun.spawn(command, { cwd, env, stderr: "pipe", stdin: "ignore", stdout: "pipe" });
  const [stdout, stderr] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text()]);
  return { exitCode: await child.exited, stderr, stdout };
}

async function succeeds(command: string[], env: Record<string, string>, cwd: string): Promise<string> {
  const { exitCode, stderr, stdout } = await run(command, env, cwd);
  assert.equal(exitCode, 0, `${command.join(" ")} exited ${exitCode}\n${stdout}${stderr}`);
  return stdout;
}

async function publish(tarball: string): Promise<Manifest> {
  const path = join(TARBALLS, tarball);
  const packed = await succeeds(["tar", "-xzOf", path, "package/package.json"], { PATH: SYSTEM_PATH }, scratch);
  const manifest = JSON.parse(packed) as Manifest;
  const { name, version } = manifest;
  assert.equal(releases[name], undefined, `${name} was packed twice`);
  const integrity = `sha512-${createHash("sha512").update(fs.readFileSync(path)).digest("base64")}`;
  const dist = { integrity, tarball: `${REGISTRY_URL}${tarball}` };
  releases[name] = { "dist-tags": { latest: version }, name, versions: { [version]: { ...manifest, dist } } };
  return manifest;
}

function installers(): Installer[] {
  const npm = {
    ...(process.env as Record<string, string>),
    npm_config_cache: join(scratch, "npm cache"),
    npm_config_globalconfig: join(scratch, "global npmrc"),
    npm_config_registry: REGISTRY_URL,
    npm_config_update_notifier: "false",
    npm_config_userconfig: join(scratch, "user npmrc"),
  };
  const bun = {
    BUN_CONFIG_REGISTRY: REGISTRY_URL,
    BUN_INSTALL_CACHE_DIR: join(scratch, "bun cache"),
    DO_NOT_TRACK: "1",
    HOME: scratch,
    PATH: SYSTEM_PATH,
  };
  return [
    { env: npm, install: ["npm", "install", "--no-audit", "--no-fund"], name: "npm" },
    { env: bun, install: [process.execPath, "add"], name: "bun" },
  ];
}

async function startsInstalled(unit: string, launcher: Manifest, { env, install, name }: Installer): Promise<void> {
  const directory = join(scratch, `${unit} with ${name}`);
  fs.mkdirSync(directory);
  fs.writeFileSync(join(directory, "package.json"), "{}\n");
  await succeeds([...install, `${launcher.name}@${launcher.version}`], env, directory);
  assert.deepEqual(
    fs.readdirSync(join(directory, "node_modules/@r5n")).sort(),
    [unit, `${unit}-${PLATFORM}`],
    `what ${name} installed for ${launcher.name}`,
  );

  const report = REPORTS.exec(fs.readFileSync(join(REPOSITORY_ROOT, unit, "release.conf"), "utf8"))?.[1];
  const commands = Object.keys(launcher.bin ?? {});
  assert.ok(commands.length > 0, `${launcher.name} has no command`);
  for (const command of commands) {
    const bin = join(directory, "node_modules/.bin", command);
    const start = (words: string[]) => run([bin, ...words], { HOME: scratch, PATH: SYSTEM_PATH }, directory);
    const version = { exitCode: 0, stderr: "", stdout: `${report} ${launcher.version}\n` };
    assert.deepEqual(await start(["--version"]), version, `${command} --version`);
    const told = { exitCode: STAND_IN_EXIT_CODE, stderr: "", stdout: `${[unit, ...WORDS].join("|")}\n` };
    assert.deepEqual(await start(WORDS), told, `${command} with arguments`);
  }
  console.log(`install-test: ${launcher.name}@${launcher.version} with ${name}: ${commands.join(", ")}`);
}

try {
  const units = [...new Bun.Glob("*/release.conf").scanSync({ cwd: REPOSITORY_ROOT })].map(dirname).sort();
  assert.ok(units.length > 0, `no directory of ${REPOSITORY_ROOT} has a release.conf`);
  const manifests = await Promise.all(fs.readdirSync(TARBALLS).map(publish));
  const expected = units.flatMap((unit) => ["", ...PLATFORMS.map((each) => `-${each}`)].map((end) => unit + end));
  assert.deepEqual(manifests.map(({ name }) => name).sort(), expected.map((name) => `@r5n/${name}`).sort());
  for (const unit of units) {
    const launcher = manifests.find(({ name }) => name === `@r5n/${unit}`) ?? assert.fail(`${unit} was not packed`);
    for (const installer of installers()) await startsInstalled(unit, launcher, installer);
  }
} finally {
  await server.stop(true);
  fs.rmSync(scratch, { force: true, recursive: true });
}
console.log("install-test: ok");
