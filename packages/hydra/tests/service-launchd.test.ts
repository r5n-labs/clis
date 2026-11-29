import { afterEach, describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import manifest from "../package.json";
import {
  fleetService,
  HOST_SERVICE_LABEL,
  hasQuarantine,
  hostService,
  installedServiceFindings,
  PlistValueError,
  renderServiceScript,
} from "../src/service";
import { currentAccount } from "../src/service/account";
import { SERVICE_PATH } from "../src/toolchain";
import { removeRoots, tempRoot } from "./helpers/host";

const CLI_PATH = resolve(import.meta.dir, "../src/cli.ts");
const CLI = `/opt/hydra/lib/hydra/${manifest.version}/dist/cli.js`;
const RUNTIME = ["/opt/hydra/bin/bun", "--no-env-file", "--no-install", CLI];
const ROOT_UID = 0;
const FAILURE = 1;
const PLIST_MODE = 0o644;
const GROUP_WRITABLE = 0o664;
const onMacos = process.platform === "darwin";
const roots: string[] = [];

afterEach(() => removeRoots(roots));

type Plist = Record<string, unknown>;

async function parsePlist(text: string): Promise<Plist> {
  const path = join(tempRoot(roots, "hydra-plist-"), "service.plist");
  writeFileSync(path, text);
  const proc = Bun.spawn(["/usr/bin/plutil", "-convert", "json", "-o", "-", path], { stderr: "pipe", stdout: "pipe" });
  const [exitCode, stdout, stderr] = await Promise.all([
    proc.exited,
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
  ]);
  if (exitCode !== 0) throw new Error(`plutil refused the property list: ${stderr}`);
  return JSON.parse(stdout) as Plist;
}

async function hydra(argv: readonly string[], env: Record<string, string>) {
  const proc = Bun.spawn([process.execPath, CLI_PATH, ...argv], {
    env: { ...process.env, ...env },
    stderr: "pipe",
    stdout: "pipe",
  });
  const [exitCode, stdout, stderr] = await Promise.all([
    proc.exited,
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
  ]);
  return { exitCode, output: stdout + stderr, stdout };
}

function fleetHome(): string {
  const root = tempRoot(roots, "hydra-service-");
  mkdirSync(join(root, ".hydra"));
  writeFileSync(join(root, ".hydra/config.json"), JSON.stringify({ fleet: { id: "acme" }, profiles: {} }));
  return join(root, ".hydra");
}

describe.if(onMacos)("LaunchDaemon property lists", () => {
  test("the host daemon runs as root from absolute paths with PATH and HOME only", async () => {
    const plist = await parsePlist(hostService({ budget: "/etc/hydra/host.json" }).plist);

    expect(plist).toEqual({
      AbandonProcessGroup: false,
      EnvironmentVariables: { HOME: "/var/root", PATH: SERVICE_PATH.join(":") },
      ExitTimeOut: 30,
      KeepAlive: true,
      Label: HOST_SERVICE_LABEL,
      ProgramArguments: [...RUNTIME, "host", "serve", "--budget", "/etc/hydra/host.json"],
      RunAtLoad: true,
      StandardErrorPath: "/var/log/hydra-host.log",
      StandardOutPath: "/var/log/hydra-host.log",
      ThrottleInterval: 30,
      Umask: 0o022,
      WorkingDirectory: "/",
    });
  });

  test("a fleet's service names its account and leaves guests running when hydra serve stops", async () => {
    const plist = await parsePlist(
      fleetService({ account: "acme-ci", accountHome: "/var/acme", fleet: "acme", home: "/var/acme/.hydra" }).plist,
    );

    expect(plist).toEqual({
      AbandonProcessGroup: true,
      EnvironmentVariables: {
        HOME: "/var/acme",
        HYDRA_HOME: "/var/acme/.hydra",
        PATH: SERVICE_PATH.join(":"),
        TART_NO_AUTO_PRUNE: "1",
      },
      ExitTimeOut: 60,
      KeepAlive: true,
      Label: "org.r5nlabs.hydra.fleet.acme",
      ProgramArguments: [...RUNTIME, "serve"],
      RunAtLoad: true,
      StandardErrorPath: "/var/acme/.hydra/serve.log",
      StandardOutPath: "/var/acme/.hydra/serve.log",
      ThrottleInterval: 30,
      Umask: 0o077,
      UserName: "acme-ci",
      WorkingDirectory: "/",
    });
  });

  test("hydra service print takes the account from the directory entry and inherits nothing from its caller", async () => {
    const home = fleetHome();
    const leaked = "inherited-token-value-must-stay-out";

    const { exitCode, stdout } = await hydra(["service", "print", "--socket", "/var/run/hydra/acme.sock"], {
      GH_TOKEN: leaked,
      HOME: "/nonexistent/caller-home",
      HYDRA_GITHUB_API_URL: "https://ghe.example/api/v3",
      HYDRA_HOME: home,
      PATH: `/opt/homebrew/bin:${process.env.PATH ?? ""}`,
    });
    const plist = await parsePlist(stdout);

    expect(exitCode).toBe(0);
    expect(stdout).not.toContain(leaked);
    expect(stdout).not.toContain("ghe.example");
    expect(stdout).not.toContain("homebrew");
    expect(plist.UserName).toBe(currentAccount().name);
    expect(plist.EnvironmentVariables).toEqual({
      HOME: currentAccount().home,
      HYDRA_HOME: home,
      PATH: SERVICE_PATH.join(":"),
      TART_NO_AUTO_PRUNE: "1",
    });
    expect(plist.ProgramArguments).toEqual([...RUNTIME, "serve", "--socket", "/var/run/hydra/acme.sock"]);
  });

  test("hydra service print --host has no UserName", async () => {
    const { exitCode, stdout } = await hydra(["service", "print", "--host"], { HYDRA_HOME: fleetHome() });
    const plist = await parsePlist(stdout);

    expect(exitCode).toBe(0);
    expect(plist.UserName).toBeUndefined();
    expect(plist.ProgramArguments).toEqual([...RUNTIME, "host", "serve"]);
  });

  test("values are escaped, so a path with markup characters reads back unchanged", async () => {
    const home = "/var/a&b <c> 'd\"/.hydra";

    const plist = await parsePlist(
      fleetService({ account: "acme-ci", accountHome: "/var/a", fleet: "acme", home }).plist,
    );

    expect((plist.EnvironmentVariables as Plist).HYDRA_HOME).toBe(home);
  });
});

describe("refusals", () => {
  test("a control character never reaches a property list", () => {
    expect(() =>
      fleetService({ account: "acme\u0007", accountHome: "/var/acme", fleet: "acme", home: "/var/acme/.hydra" }),
    ).toThrow(PlistValueError);
  });

  test("a home without a fleet and misplaced flags are refused", async () => {
    const root = tempRoot(roots, "hydra-service-");
    const noFleet = await hydra(["service", "print"], { HYDRA_HOME: join(root, ".hydra") });
    const budget = await hydra(["service", "print", "--budget", "/etc/hydra/host.json"], { HYDRA_HOME: fleetHome() });
    const socket = await hydra(["service", "print", "--host", "--socket", "/tmp/x.sock"], { HYDRA_HOME: fleetHome() });
    const stage = await hydra(["service", "print", "--script"], { HYDRA_HOME: fleetHome() });

    expect(noFleet.exitCode).toBe(FAILURE);
    expect(noFleet.output).toContain("config.json names no fleet");
    expect(budget.output).toContain("--budget goes with --host");
    expect(socket.output).toContain("--socket is for a fleet's service, not --host");
    expect(stage.output).toContain("--script and --stage go together");
  });
});

describe("the root script that installs a property list", () => {
  const service = hostService();

  test("checks the staged file's hash and refuses one with the quarantine attribute before installing it", async () => {
    const text = renderServiceScript({ service, stage: "/var/stage" });
    const expected = new Bun.CryptoHasher("sha256").update(service.plist).digest("hex");

    expect(text).toContain(`staged='/var/stage/${HOST_SERVICE_LABEL}.plist'\n`);
    expect(text).toContain(`target='/Library/LaunchDaemons/${HOST_SERVICE_LABEL}.plist'\n`);
    expect(text).toContain(`expected=${expected}\n`);
    expect(text.indexOf('xattr -p com.apple.quarantine "$staged"')).toBeLessThan(text.indexOf("install -o root"));
    expect(text.indexOf('xattr -p com.apple.quarantine "$target"')).toBeLessThan(text.indexOf("launchctl bootstrap"));
    expect(text).toContain('install -o root -g wheel -m 0644 "$work/plist" "$target"');
  });

  test("is valid sh and stops at once when not run as root", async () => {
    const root = tempRoot(roots, "hydra-service-");
    const stage = join(root, "stage");
    mkdirSync(stage);
    const script = join(root, "install.sh");
    writeFileSync(script, renderServiceScript({ service, stage }));

    const syntax = Bun.spawnSync(["/bin/sh", "-n", script]);
    const run = Bun.spawnSync(["/bin/sh", script], { stderr: "pipe" });

    expect(syntax.exitCode).toBe(0);
    expect(run.exitCode).toBe(FAILURE);
    expect(run.stderr.toString()).toBe("hydra service: run this script as root\n");
    expect(readdirSync(stage)).toEqual([]);
  });
});

describe.if(onMacos)("installed services", () => {
  test("a hydra property list with the quarantine attribute or a writable mode is reported; others are ignored", async () => {
    const directory = tempRoot(roots, "hydra-daemons-");
    const host = join(directory, `${HOST_SERVICE_LABEL}.plist`);
    const fleet = join(directory, "org.r5nlabs.hydra.fleet.acme.plist");
    const open = join(directory, "org.r5nlabs.hydra.fleet.zeta.plist");
    const other = join(directory, "com.example.agent.plist");
    for (const path of [host, fleet, open, other]) writeFileSync(path, hostService().plist, { mode: PLIST_MODE });
    chmodSync(open, GROUP_WRITABLE);
    chmodSync(other, GROUP_WRITABLE);
    Bun.spawnSync(["/usr/bin/xattr", "-w", "com.apple.quarantine", "0081;00000000;Browser;", fleet]);
    Bun.spawnSync(["/usr/bin/xattr", "-w", "com.apple.quarantine", "0081;00000000;Browser;", other]);

    const findings = await installedServiceFindings({ directory, owners: [ROOT_UID, process.getuid?.() ?? ROOT_UID] });

    expect(await hasQuarantine(fleet)).toBe(true);
    expect(await hasQuarantine(host)).toBe(false);
    expect(findings.map(({ detail, path }) => ({ detail, path }))).toEqual([
      { detail: "carries com.apple.quarantine, so launchd will not load it", path: fleet },
      { detail: "is writable by its group or by other users", path: open },
    ]);
  });

  test("only root may own an installed property list", async () => {
    const directory = tempRoot(roots, "hydra-daemons-");
    const host = join(directory, `${HOST_SERVICE_LABEL}.plist`);
    writeFileSync(host, hostService().plist, { mode: PLIST_MODE });

    const findings = await installedServiceFindings({ directory });

    expect(findings.map((finding) => finding.detail)).toEqual([`is owned by uid ${process.getuid?.()}, not root`]);
  });
});
