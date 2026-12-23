import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { runProcess } from "./test-support";

const SCRIPT = join(import.meta.dir, "npm-bootstrap-placeholder.ts");
const NAME = "@r5n/atlas-darwin-arm64";
const NOT_FOUND_STATUS = 404;
const SERVER_ERROR_STATUS = 500;
const FORBIDDEN_STATUS = 403;
const MESSAGE = `Placeholder for trusted publishing; install a released version of ${NAME}`;

type Packument = {
  "dist-tags": Record<string, string>;
  name: string;
  versions: Record<string, Record<string, unknown>>;
};
type RegistryOptions = { existing?: boolean; failDeprecate?: boolean; failView?: boolean };
type Registry = { env: Record<string, string | undefined>; puts: Packument[] };

let fixture: string;
const servers: ReturnType<typeof Bun.serve>[] = [];

beforeEach(() => {
  fixture = mkdtempSync(join(tmpdir(), "r5n-npm-bootstrap-"));
});

afterEach(() => {
  for (const server of servers.splice(0)) server.stop(true);
  rmSync(fixture, { force: true, recursive: true });
});

function startRegistry(options: RegistryOptions = {}): Registry {
  const puts: Packument[] = [];
  let stored: Packument | undefined = options.existing
    ? { "dist-tags": { latest: "1.0.0" }, name: NAME, versions: { "1.0.0": { name: NAME, version: "1.0.0" } } }
    : undefined;
  const server = Bun.serve({
    port: 0,
    async fetch(request) {
      if (request.method === "GET") {
        if (options.failView) return Response.json({ error: "unavailable" }, { status: SERVER_ERROR_STATUS });
        return stored
          ? Response.json({ ...stored, _rev: `${puts.length}-fixture` })
          : Response.json({ error: "not_found" }, { status: NOT_FOUND_STATUS });
      }
      if (request.method !== "PUT") return Response.json({ error: "unsupported" }, { status: NOT_FOUND_STATUS });
      const body = (await request.json()) as Packument;
      if (stored && options.failDeprecate) return Response.json({ error: "forbidden" }, { status: FORBIDDEN_STATUS });
      puts.push(body);
      stored = {
        "dist-tags": { ...stored?.["dist-tags"], ...body["dist-tags"] },
        name: body.name,
        versions: body.versions,
      };
      return Response.json({ ok: true });
    },
  });
  servers.push(server);
  const userConfig = join(fixture, "npmrc");
  const globalConfig = join(fixture, "global-npmrc");
  writeFileSync(userConfig, `registry=${server.url}\n//${server.url.host}/:_authToken=test-token\n`);
  writeFileSync(globalConfig, "");
  const env: Record<string, string | undefined> = {
    ...process.env,
    NPM_CONFIG_FETCH_RETRIES: "0",
    NPM_CONFIG_GLOBALCONFIG: globalConfig,
    NPM_CONFIG_PROVENANCE: "false",
    NPM_CONFIG_REGISTRY: String(server.url),
    NPM_CONFIG_USERCONFIG: userConfig,
  };
  delete env.NPM_CONFIG_TAG;
  delete env.npm_config_tag;
  return { env, puts };
}

function bootstrap(args: readonly string[], registry: Registry) {
  return runProcess(["bun", SCRIPT, ...args], { cwd: fixture, env: registry.env });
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
    ]) {
      expect(result.stdout).toContain(line);
    }
  });

  test("publishes nothing with --dry-run and still prints the settings", async () => {
    const registry = startRegistry();
    const result = await bootstrap([NAME, "--dry-run"], registry);

    expect(result.exitCode, result.stderr).toBe(0);
    expect(registry.puts).toEqual([]);
    expect(result.stdout).toContain("Workflow filename: release.yml");
  });

  test("refuses a name the registry already has", async () => {
    const registry = startRegistry({ existing: true });
    const result = await bootstrap([NAME], registry);

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain(`${NAME} already exists on the registry; configure its trusted publisher instead`);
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
    expect(result.stderr).toContain(`Deprecating ${NAME}@0.0.0 failed`);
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
