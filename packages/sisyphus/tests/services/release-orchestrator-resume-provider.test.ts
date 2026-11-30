import { afterEach, describe, expect, test } from "bun:test";
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ReleaseLedger } from "../../src/services/release-ledger";
import { GITHUB_DESTINATION, routeGitHubRemote } from "../helpers/github-remote";
import {
  type Fixture,
  gitText,
  makePackage,
  makePendingStone,
  RELEASE_TAG,
  recordReleaseCommit,
  setupReleaseFixture,
} from "../helpers/release-orchestrator";

const CLI_PATH = join(import.meta.dir, "../../src/cli.ts");
const EXECUTABLE_MODE = 0o755;
const PROVIDER_RELEASE = {
  notes: [
    "`@fixture/foo` 1.0.0 → 1.0.1",
    "",
    "<details>",
    "<summary>Stones (1)</summary>",
    "",
    "### ship it",
    "",
    "</details>",
  ].join("\n"),
  tag: RELEASE_TAG,
  title: "@fixture/foo v1.0.1",
};

type ResumeOutcome = { exitCode: number; report: { error?: { causes?: string[]; hint?: string; message: string } } };

async function resumeWithFailingGh(fixture: Fixture, gh: string, providerState: "pending" | "started") {
  const { root, remote } = fixture;
  process.chdir(root);
  const github = await routeGitHubRemote(root, remote);
  writeFileSync(join(root, ".git/github-bin/gh"), gh, { mode: EXECUTABLE_MODE });
  const pkg = makePackage();
  const head = await gitText(root, ["rev-parse", "HEAD"]);
  const ledger = await ReleaseLedger.create(
    {
      options: {
        changelog: false,
        createRelease: true,
        dryRun: false,
        npm: false,
        npmTag: "latest",
        publishOnly: true,
        push: true,
        tags: true,
      },
      packages: [pkg],
      stones: [makePendingStone()],
    },
    root,
  );
  await recordReleaseCommit(ledger, root, head);
  await ledger.configurePush("origin", GITHUB_DESTINATION, [
    { destination: "refs/heads/main", oid: head, source: "refs/heads/main" },
    { destination: `refs/tags/${RELEASE_TAG}`, oid: head, source: `refs/tags/${RELEASE_TAG}` },
  ]);
  await ledger.configureProviderRelease(pkg.name, PROVIDER_RELEASE);
  await ledger.setPhase("local-ready");
  await ledger.markPush("started");
  await Bun.$`git push -q ${remote} ${`${head}:refs/tags/${RELEASE_TAG}`} ${`${head}:refs/heads/main`}`.quiet();
  await ledger.markPush("completed");
  if (providerState === "started") {
    await ledger.setPhase("external");
    await ledger.markProviderRelease(pkg.name, "started");
  }

  const child = Bun.spawn([process.execPath, CLI_PATH, "roll", "--resume", "--json"], {
    cwd: root,
    env: github.env,
    stderr: "pipe",
    stdin: "ignore",
    stdout: "pipe",
  });
  const [exitCode, stdout] = await Promise.all([child.exited, new Response(child.stdout).text()]);
  return { exitCode, report: JSON.parse(stdout) } as ResumeOutcome;
}

describe("ReleaseOrchestrator provider release resume", () => {
  const originalCwd = process.cwd();
  let fixture: Fixture | undefined;

  afterEach(() => {
    process.chdir(originalCwd);
    if (fixture) {
      rmSync(fixture.root, { force: true, recursive: true });
      rmSync(fixture.remote, { force: true, recursive: true });
    }
    fixture = undefined;
  });

  test("reports a provider request failure during resume as an incomplete release", async () => {
    fixture = await setupReleaseFixture(false);
    const gh = '#!/bin/sh\nif [ "$1" = auth ]; then exit 0; fi\necho "HTTP 502: Bad Gateway" >&2\nexit 1\n';

    const { exitCode, report } = await resumeWithFailingGh(fixture, gh, "pending");

    expect(exitCode).toBe(1);
    expect(report.error?.message).toBe(
      `Release incomplete after git provider release creation for ${RELEASE_TAG} began`,
    );
    expect(report.error?.hint).toBe("Local state preserved; run sis roll --resume to reconcile and continue.");
    expect(report.error?.causes?.[0]).toContain("HTTP 502: Bad Gateway");
    expect(
      (await ReleaseLedger.loadActive(fixture.root))?.data.operations.providerReleases["@fixture/foo"]?.state,
    ).toBe("started");
  });

  test("keeps the reconcile refusal when the provider cannot confirm a started release", async () => {
    fixture = await setupReleaseFixture(false);
    const gh = [
      "#!/bin/sh",
      'if [ "$1" = auth ]; then exit 0; fi',
      'if [ "$1" = api ]; then printf "HTTP/2.0 404 Not Found\\n\\n{}"; exit 1; fi',
      "exit 1",
      "",
    ].join("\n");

    const { exitCode, report } = await resumeWithFailingGh(fixture, gh, "started");

    expect(exitCode).toBe(1);
    expect(report.error?.message).toBe(`Cannot safely resume provider release ${RELEASE_TAG}`);
    expect(report.error?.hint).toBe(
      "The provider does not confirm the previous creation; inspect the release manually",
    );
  });
});
