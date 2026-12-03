import { afterEach, describe, expect, test } from "bun:test";
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ReleaseLedger } from "../../src/services/release-ledger";
import { runSis } from "../helpers/cli";
import { routeGitHubRemote, seedPushedProviderRelease } from "../helpers/github-remote";
import { type Fixture, PACKAGE_NAME, RELEASE_TAG, setupReleaseFixture } from "../helpers/release-orchestrator";

const EXECUTABLE_MODE = 0o755;

type ResumeOutcome = { exitCode: number; report: { error?: { causes?: string[]; hint?: string; message: string } } };

async function resumeWithFailingGh(fixture: Fixture, gh: string, providerState: "pending" | "started") {
  const { root, remote } = fixture;
  process.chdir(root);
  const github = await routeGitHubRemote(root, remote);
  writeFileSync(join(root, ".git/github-bin/gh"), gh, { mode: EXECUTABLE_MODE });
  const { ledger } = await seedPushedProviderRelease(fixture, [`refs/tags/${RELEASE_TAG}`, "refs/heads/main"]);
  if (providerState === "started") {
    await ledger.setPhase("external");
    await ledger.markProviderRelease(PACKAGE_NAME, "started");
  }

  const { exitCode, stdout } = await runSis(["roll", "--resume", "--json"], { cwd: root, env: github.env });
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
