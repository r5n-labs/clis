import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { runProcess } from "./test-support";

const SCRIPT = join(import.meta.dir, "npm-bootstrap-placeholder.ts");
const NAME = "@r5n/atlas-darwin-arm64";
const ACCEPTED_STATUS = 202;
const UNAUTHORIZED_STATUS = 401;
const NOT_FOUND_STATUS = 404;
const SERVER_ERROR_STATUS = 500;
const FORBIDDEN_STATUS = 403;
const ONE_TIME_PASSWORD = "123456";
const PASSWORD_PATH = "/one-time-password";
const POLL_SECONDS = "1";
const CTRL_C = "\x03";
const EXECUTABLE_MODE = 0o755;
const MESSAGE = `Placeholder for trusted publishing; install a released version of ${NAME}`;
const DESCRIPTION = `Placeholder that reserves ${NAME} for trusted publishing; install a released version`;
const REFUSAL = `${NAME} already exists on the registry; configure its trusted publisher instead`;

type Packument = {
  "dist-tags": Record<string, string>;
  name: string;
  versions: Record<string, Record<string, unknown>>;
};
type RegistryOptions = {
  existing?: Record<string, Record<string, unknown>>;
  failDeprecate?: boolean;
  failPublish?: boolean;
  failView?: boolean;
  hiddenViews?: number;
  secondFactor?: boolean;
  unconfirmedAfter?: number;
};
type Registry = {
  confirm: () => void;
  env: Record<string, string | undefined>;
  polled: Promise<void>;
  puts: Packument[];
  temporary: string;
};

let fixture: string;
const servers: ReturnType<typeof Bun.serve>[] = [];

beforeEach(() => {
  fixture = mkdtempSync(join(tmpdir(), "r5n-npm-bootstrap-"));
});

afterEach(() => {
  for (const server of servers.splice(0)) server.stop(true);
  rmSync(fixture, { force: true, recursive: true });
});

function packument(versions: Record<string, Record<string, unknown>>): Packument {
  const entries = Object.entries(versions).map(([version, manifest]) => [
    version,
    { name: NAME, version, ...manifest },
  ]);
  return {
    "dist-tags": { latest: Object.keys(versions).at(-1) ?? "" },
    name: NAME,
    versions: Object.fromEntries(entries),
  };
}

function startRegistry(options: RegistryOptions = {}): Registry {
  const puts: Packument[] = [];
  const poll = Promise.withResolvers<void>();
  let unconfirmedAfter = options.unconfirmedAfter;
  let stored = options.existing && packument(options.existing);
  let hiddenViews = options.hiddenViews ?? 0;
  const server = Bun.serve({
    port: 0,
    async fetch(request) {
      if (request.method === "GET") {
        if (new URL(request.url).pathname === PASSWORD_PATH) {
          if (puts.length !== unconfirmedAfter) return Response.json({ token: ONE_TIME_PASSWORD });
          poll.resolve();
          return Response.json({}, { headers: { "retry-after": POLL_SECONDS }, status: ACCEPTED_STATUS });
        }
        if (options.failView) return Response.json({ error: "unavailable" }, { status: SERVER_ERROR_STATUS });
        if (stored && hiddenViews > 0) {
          hiddenViews--;
          return Response.json({ error: "not_found" }, { status: NOT_FOUND_STATUS });
        }
        return stored
          ? Response.json({ ...stored, _rev: `${puts.length}-fixture` })
          : Response.json({ error: "not_found" }, { status: NOT_FOUND_STATUS });
      }
      if (request.method !== "PUT") return Response.json({ error: "unsupported" }, { status: NOT_FOUND_STATUS });
      const body = (await request.json()) as Packument;
      if (options.secondFactor && request.headers.get("npm-otp") !== ONE_TIME_PASSWORD) {
        return Response.json(
          { authUrl: new URL("/login", request.url), doneUrl: new URL(PASSWORD_PATH, request.url) },
          { headers: { "www-authenticate": "OTP" }, status: UNAUTHORIZED_STATUS },
        );
      }
      if (stored ? options.failDeprecate : options.failPublish) {
        return Response.json({ error: "forbidden" }, { status: FORBIDDEN_STATUS });
      }
      puts.push(body);
      stored = {
        "dist-tags": { latest: "0.0.0", ...stored?.["dist-tags"], ...body["dist-tags"] },
        name: body.name,
        versions: body.versions,
      };
      return Response.json({ ok: true });
    },
  });
  servers.push(server);
  const userConfig = join(fixture, "npmrc");
  const globalConfig = join(fixture, "global-npmrc");
  const temporary = join(fixture, "tmp");
  mkdirSync(temporary, { recursive: true });
  writeFileSync(userConfig, `registry=${server.url}\n//${server.url.host}/:_authToken=test-token\n`);
  writeFileSync(globalConfig, "");
  const env: Record<string, string | undefined> = {
    ...process.env,
    NPM_CONFIG_BROWSER: "false",
    NPM_CONFIG_FETCH_RETRIES: "0",
    NPM_CONFIG_GLOBALCONFIG: globalConfig,
    NPM_CONFIG_PROVENANCE: "false",
    NPM_CONFIG_REGISTRY: String(server.url),
    NPM_CONFIG_USERCONFIG: userConfig,
    TMPDIR: temporary,
  };
  delete env.NPM_CONFIG_TAG;
  delete env.npm_config_tag;
  const confirm = () => {
    unconfirmedAfter = undefined;
  };
  return { confirm, env, polled: poll.promise, puts, temporary };
}

function bootstrap(args: readonly string[], registry: Registry) {
  return runProcess(["bun", SCRIPT, ...args], { cwd: fixture, env: registry.env });
}

function leftoverDirectories(registry: Registry): string[] {
  return readdirSync(registry.temporary).filter((entry) => entry.startsWith("npm-bootstrap-"));
}

async function bootstrapOnTerminal(args: readonly string[], registry: Registry, interruptAfter?: Promise<void>) {
  const decoder = new TextDecoder();
  let screen = "";
  const child = Bun.spawn(["bun", SCRIPT, ...args], {
    cwd: fixture,
    env: registry.env,
    terminal: {
      data: (_, data) => {
        screen += decoder.decode(data, { stream: true });
      },
    },
  });
  await Promise.race([interruptAfter?.then(() => child.terminal?.write(CTRL_C)), child.exited]);
  const exitCode = await child.exited;
  child.terminal?.close();
  return { exitCode, screen };
}

describe("npm-bootstrap-placeholder.ts", () => {
  test("publishes a deprecated 0.0.0 under the bootstrap tag and prints the trusted-publisher settings", async () => {
    const registry = startRegistry();
    const result = await bootstrap([NAME], registry);

    expect(result.exitCode, result.stderr).toBe(0);
    const [published, deprecated] = registry.puts;
    expect(registry.puts).toHaveLength(2);
    expect(published?.["dist-tags"]).toEqual({ bootstrap: "0.0.0" });
    expect(published?.versions["0.0.0"]).toMatchObject({
      name: NAME,
      repository: { type: "git", url: "git+https://github.com/r5n-labs/clis.git" },
      version: "0.0.0",
    });
    expect(deprecated?.versions["0.0.0"]?.deprecated).toBe(MESSAGE);
    for (const line of [
      `https://www.npmjs.com/package/${NAME}/access`,
      "Publisher: GitHub Actions",
      "Organization or user: r5n-labs",
      "Repository: clis",
      "Workflow filename: release.yml",
      "Environment name: release",
      `npm trust github ${NAME} --file release.yml --repo r5n-labs/clis --env release --allow-publish`,
    ]) {
      expect(result.stdout).toContain(line);
    }
  });

  test("deprecates only once npm shows the version that it accepted", async () => {
    const registry = startRegistry({ hiddenViews: 2 });
    const result = await bootstrap([NAME], registry);

    expect(result.exitCode, result.stderr).toBe(0);
    expect(result.stdout).toContain(`Waiting until npm shows ${NAME}@0.0.0`);
    expect(registry.puts).toHaveLength(2);
    expect(registry.puts[1]?.versions["0.0.0"]?.deprecated).toBe(MESSAGE);
  });

  test("shows npm's own output while it publishes", async () => {
    const result = await bootstrap([NAME], startRegistry());

    expect(result.exitCode, result.stderr).toBe(0);
    expect(result.stdout.split("\n")).toContain(`+ ${NAME}@0.0.0`);
  });

  test("lets npm wait for the second factor on the terminal, for the publish and the deprecation", async () => {
    const registry = startRegistry({ secondFactor: true });
    const result = await bootstrapOnTerminal([NAME], registry);

    expect(result.exitCode, result.screen).toBe(0);
    expect(result.screen).toContain("Authenticate your account at");
    expect(registry.puts).toHaveLength(2);
    expect(registry.puts[1]?.versions["0.0.0"]?.deprecated).toBe(MESSAGE);
  });

  test("prints the recovery when Ctrl-C ends the wait for the deprecation's second factor, and repairs it on a second run", async () => {
    const registry = startRegistry({ secondFactor: true, unconfirmedAfter: 1 });
    const interrupted = await bootstrapOnTerminal([NAME], registry, registry.polled);

    expect(interrupted.exitCode, interrupted.screen).toBe(1);
    expect(registry.puts).toHaveLength(1);
    expect(interrupted.screen).toContain(`Deprecating ${NAME}@0.0.0 failed: npm deprecate was interrupted`);
    expect(interrupted.screen).toContain(`npm deprecate ${NAME}@0.0.0 "${MESSAGE}"`);
    expect(interrupted.screen).toContain("Workflow filename: release.yml");

    registry.confirm();
    const repaired = await bootstrapOnTerminal([NAME], registry);
    expect(repaired.exitCode, repaired.screen).toBe(0);
    expect(registry.puts).toHaveLength(2);
    expect(registry.puts[1]?.versions["0.0.0"]?.deprecated).toBe(MESSAGE);
    expect(repaired.screen).toContain("Workflow filename: release.yml");
  });

  test("names the interrupted publish and removes its directory when Ctrl-C ends the wait for the second factor", async () => {
    const registry = startRegistry({ secondFactor: true, unconfirmedAfter: 0 });
    const result = await bootstrapOnTerminal([NAME], registry, registry.polled);

    expect(result.exitCode, result.screen).toBe(1);
    expect(registry.puts).toEqual([]);
    expect(result.screen).toContain(`Publishing ${NAME}@0.0.0 failed: npm publish was interrupted`);
    expect(leftoverDirectories(registry)).toEqual([]);
  });

  test("names the failed publish and leaves npm's own error on stderr", async () => {
    const registry = startRegistry({ failPublish: true });
    const result = await bootstrap([NAME], registry);

    expect(result.exitCode).toBe(1);
    expect(registry.puts).toEqual([]);
    expect(result.stderr).toContain("E403");
    expect(result.stderr).toContain(
      `Publishing ${NAME}@0.0.0 failed: npm publish exited with code 1; its own output above says why`,
    );
    expect(result.stdout).not.toContain("Workflow filename");
  });

  test("publishes nothing with --dry-run and still prints the settings", async () => {
    const registry = startRegistry();
    const result = await bootstrap([NAME, "--dry-run"], registry);

    expect(result.exitCode, result.stderr).toBe(0);
    expect(registry.puts).toEqual([]);
    expect(result.stdout).toContain("Workflow filename: release.yml");
  });

  test.each([
    ["beside a staged version", { "0.0.0-stage": {}, "0.0.0": { description: DESCRIPTION } }],
    ["beside a released version", { "0.0.0": { description: DESCRIPTION }, "1.0.0": {} }],
  ])("deprecates a published placeholder %s and publishes nothing", async (_case, existing) => {
    const registry = startRegistry({ existing });
    const result = await bootstrap([NAME], registry);

    expect(result.exitCode, result.stderr).toBe(0);
    expect(registry.puts).toHaveLength(1);
    const versions = registry.puts[0]?.versions ?? {};
    expect(Object.keys(versions).sort()).toEqual(Object.keys(existing).sort());
    for (const [version, manifest] of Object.entries(versions)) {
      expect(manifest.deprecated, version).toBe(version === "0.0.0" ? MESSAGE : undefined);
    }
    expect(result.stdout).toContain("Workflow filename: release.yml");
  });

  test("only says that it would deprecate a published placeholder with --dry-run", async () => {
    const registry = startRegistry({ existing: { "0.0.0": { description: DESCRIPTION } } });
    const result = await bootstrap([NAME, "--dry-run"], registry);

    expect(result.exitCode, result.stderr).toBe(0);
    expect(registry.puts).toEqual([]);
    expect(result.stdout).toContain(`${NAME}@0.0.0 is published but not deprecated; would deprecate it (dry run)`);
    expect(result.stdout).toContain("Workflow filename: release.yml");
  });

  test.each([
    ["has only a released version", { "1.0.0": {} }],
    ["has an already deprecated placeholder", { "0.0.0": { deprecated: MESSAGE, description: DESCRIPTION } }],
    ["has a 0.0.0 that is not the placeholder", { "0.0.0": { description: "A real first version" } }],
    ["has a 0.0.0 without a description", { "0.0.0": {} }],
  ])("refuses a name that %s", async (_case, existing) => {
    const registry = startRegistry({ existing });
    const result = await bootstrap([NAME], registry);

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain(REFUSAL);
    expect(registry.puts).toEqual([]);
  });

  test.each([
    ["fails on", "echo 'npm error code E500' >&2; exit 1"],
    ["prints no JSON for", "echo 'not JSON'"],
  ])("refuses when npm %s the 0.0.0 of a name that exists", async (_case, answer) => {
    const registry = startRegistry({ existing: { "0.0.0": { description: DESCRIPTION } } });
    const shims = join(fixture, "bin");
    mkdirSync(shims);
    const realNpm = Bun.which("npm") ?? "npm";
    const shim = `#!/bin/sh\ncase "$1 $2" in "view ${NAME}@0.0.0") ${answer}; exit ;; esac\nexec "${realNpm}" "$@"\n`;
    writeFileSync(join(shims, "npm"), shim);
    chmodSync(join(shims, "npm"), EXECUTABLE_MODE);
    const env = { ...registry.env, PATH: `${shims}:${process.env.PATH}` };
    const result = await bootstrap([NAME], { ...registry, env });

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain(`Cannot tell whether ${NAME}@0.0.0 exists on the registry`);
    expect(registry.puts).toEqual([]);
  });

  test("refuses when the registry cannot say whether the name exists", async () => {
    const registry = startRegistry({ failView: true });
    const result = await bootstrap([NAME], registry);

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain(`Cannot tell whether ${NAME} exists on the registry`);
    expect(registry.puts).toEqual([]);
  });

  test("prints the deprecate command and the settings when only the deprecation fails", async () => {
    const registry = startRegistry({ failDeprecate: true });
    const result = await bootstrap([NAME], registry);

    expect(result.exitCode).toBe(1);
    expect(registry.puts).toHaveLength(1);
    expect(result.stderr).toContain("E403");
    expect(result.stderr).toContain(`Deprecating ${NAME}@0.0.0 failed: npm deprecate exited with code 1`);
    expect(result.stderr).toContain(`npm deprecate ${NAME}@0.0.0 "${MESSAGE}"`);
    expect(result.stderr).toContain("Workflow filename: release.yml");
  });

  test("refuses a name outside @r5n and reports usage without exactly one name", async () => {
    const registry = startRegistry();

    const outside = await bootstrap(["left-pad"], registry);
    expect(outside.exitCode).toBe(1);
    expect(outside.stderr).toContain("left-pad is not an @r5n package name");

    for (const args of [[], [NAME, "@r5n/other"], ["--dry-run"]]) {
      const usage = await bootstrap(args, registry);
      expect(usage.exitCode).toBe(2);
      expect(usage.stderr).toContain("usage:");
    }
    expect(registry.puts).toEqual([]);
  });
});
