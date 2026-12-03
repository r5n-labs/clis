import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import { Exit } from "@r5n/cli-core";
import { git } from "@r5n/cli-core/testing";
import { type NpmRegistryServer, serveNpmRegistry } from "../helpers/npm-registry";
import {
  type Fixture,
  makeConfig,
  makePublishPackage,
  PACKAGE_NAME,
  RELEASE_TAG,
  setupReleaseFixture,
} from "../helpers/release-orchestrator";
import { runRollJson } from "../helpers/roll";

const HTTP_NOT_FOUND = 404;
const NPM_PUSH_RELEASE = { changelog: false, createRelease: false, npm: true, push: true, tags: true };

describe("roll registry pre-check", () => {
  const originalCwd = process.cwd();
  let fixture: Fixture | undefined;
  let registry: NpmRegistryServer | undefined;

  afterEach(() => {
    registry?.stop();
    registry = undefined;
    process.chdir(originalCwd);
    if (fixture) {
      rmSync(fixture.root, { force: true, recursive: true });
      rmSync(fixture.remote, { force: true, recursive: true });
    }
    fixture = undefined;
  });

  async function prepare(view: (name: string) => Response) {
    fixture = await setupReleaseFixture(false);
    const { root } = fixture;
    process.chdir(root);
    const publishes: string[] = [];
    registry = serveNpmRegistry(root, (request) => {
      const name = decodeURIComponent(new URL(request.url).pathname.slice(1));
      if (request.method === "PUT") {
        publishes.push(name);
        return Response.json({ ok: true }, { status: 201 });
      }
      return view(name);
    });
    makePublishPackage(root, "packages/foo", PACKAGE_NAME);
    await Bun.$`git add -A`.quiet();
    await Bun.$`git commit -q -m "publish foo"`.quiet();
    return { config: makeConfig(root), head: await git(root, "rev-parse", "HEAD"), publishes, root };
  }

  async function remoteRefs(): Promise<string> {
    return (await Bun.$`git ls-remote ${fixture?.remote ?? ""}`.quiet().nothrow()).stdout.toString();
  }

  test("a version already on the registry with another artifact stops the release before anything is pushed", async () => {
    const { config, head, publishes, root } = await prepare((name) =>
      Response.json({
        "dist-tags": { latest: "1.0.1" },
        name,
        versions: { "1.0.1": { dist: { integrity: "sha512-someone-else" }, name, version: "1.0.1" } },
      }),
    );
    const before = await remoteRefs();

    const { error } = await runRollJson(config, NPM_PUSH_RELEASE);

    if (!(error instanceof Exit)) throw new Error(`Expected an Exit, got ${String(error)}`);
    expect(error.message).toBe(
      `${PACKAGE_NAME}@1.0.1 is already published on ${registry?.url} with a different artifact`,
    );
    expect(publishes).toEqual([]);
    expect(await remoteRefs()).toBe(before);
    expect(await remoteRefs()).not.toContain(RELEASE_TAG);
    expect(await git(root, "rev-parse", "HEAD")).toBe(head);
    expect(existsSync(join(root, ".git/sisyphus/release/active.json"))).toBe(false);
  });

  test("an unpublished version is released as before", async () => {
    const { config, publishes } = await prepare(() =>
      Response.json({ error: "not found" }, { status: HTTP_NOT_FOUND }),
    );

    const { error, reports } = await runRollJson(config, NPM_PUSH_RELEASE);

    expect(error).toBeNull();
    expect(reports[0]?.status).toBe("completed");
    expect(publishes).toEqual([PACKAGE_NAME]);
    expect(await remoteRefs()).toContain(RELEASE_TAG);
  });
});
