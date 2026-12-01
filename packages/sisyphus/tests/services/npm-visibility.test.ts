import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { awaitNpmVisibility, describeNpmVisibility } from "../../src/services/release/npm-visibility";
import type { ReleaseLedgerData } from "../../src/services/release-ledger";
import { type NpmRegistryServer, serveNpmRegistry } from "../helpers/npm-registry";

const PACKAGE_NAME = "@fixture/foo";
const VERSION = "1.0.1";
const TIMEOUT_SECONDS = 1;
const HTTP_UNAUTHORIZED = 401;
const WALL_CLOCK_LIMIT_MS = 15_000;

const roots: string[] = [];
const servers: NpmRegistryServer[] = [];

function publishedLedger(root: string, registry: string): ReleaseLedgerData {
  const ledger = {
    artifacts: { [PACKAGE_NAME]: { integrity: "sha512-fixture" } },
    operations: { npm: { [PACKAGE_NAME]: { state: "completed" } }, npmRegistries: { [PACKAGE_NAME]: registry } },
    packages: [{ file: join(root, "packages/foo/package.json"), name: PACKAGE_NAME, newVersion: VERSION }],
  };
  return ledger as unknown as ReleaseLedgerData;
}

function fixture(fetch: (request: Request) => Response | Promise<Response>) {
  const root = mkdtempSync(join(tmpdir(), "sisyphus-visibility-"));
  roots.push(root);
  mkdirSync(join(root, ".git"), { recursive: true });
  mkdirSync(join(root, "packages/foo"), { recursive: true });
  const server = serveNpmRegistry(root, fetch);
  servers.push(server);
  return publishedLedger(root, server.url);
}

afterEach(() => {
  for (const server of servers.splice(0)) server.stop();
  for (const root of roots.splice(0)) rmSync(root, { force: true, recursive: true });
});

describe("awaitNpmVisibility", () => {
  test("reports a registry failure as an error rather than as a pending publication", async () => {
    const ledger = fixture(() => Response.json({ error: "unauthorized" }, { status: HTTP_UNAUTHORIZED }));

    const results = await awaitNpmVisibility(ledger, TIMEOUT_SECONDS);

    expect(results.map((result) => result.state)).toEqual(["error"]);
    const [warning] = describeNpmVisibility(results, TIMEOUT_SECONDS);
    expect(warning).toContain(`${PACKAGE_NAME}@${VERSION} could not be checked`);
    expect(warning).not.toContain("may still be processing");
  });

  test("stops probing an unresponsive registry close to the configured timeout", async () => {
    const root = mkdtempSync(join(tmpdir(), "sisyphus-visibility-"));
    roots.push(root);
    mkdirSync(join(root, "packages/foo"), { recursive: true });
    const server = Bun.serve({
      fetch(request, self) {
        self.timeout(request, 0);
        return new Promise<Response>(() => undefined);
      },
      port: 0,
    });
    servers.push({ stop: () => server.stop(true), url: server.url.href });
    const ledger = publishedLedger(root, server.url.href);
    const started = Date.now();

    const results = await awaitNpmVisibility(ledger, TIMEOUT_SECONDS);

    expect(Date.now() - started).toBeLessThan(WALL_CLOCK_LIMIT_MS);
    expect(results.map((result) => result.state)).toEqual(["pending"]);
  });
});
