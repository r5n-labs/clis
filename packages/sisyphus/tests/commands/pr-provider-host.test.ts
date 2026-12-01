import { afterEach, describe, expect, test } from "bun:test";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createPrFixture, type PrFixture, type PrFixtureOptions, runPr } from "../helpers/pull-request";

const CLI_PATH = join(import.meta.dir, "../../src/cli.ts");
const fixtures: PrFixture[] = [];
const GITLAB_REMOTE = "https://gitlab.example.com/current/project.git";
const GITLAB_MR_URL = "https://gitlab.example.com/current/project/-/merge_requests/7";

async function fixture(provider: "github" | "gitlab", options: PrFixtureOptions): Promise<PrFixture> {
  const value = await createPrFixture(provider, options);
  fixtures.push(value);
  return value;
}

function configure(f: PrFixture, provider: Record<string, string>): void {
  writeFileSync(join(f.root, ".sisyphus/config.json"), `${JSON.stringify({ provider, stones: [] })}\n`);
}

function providerCalls(f: PrFixture): string[][] {
  return readFileSync(join(f.root, "provider-calls"), "utf8")
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as string[]);
}

async function sis(f: PrFixture, args: string[]) {
  const child = Bun.spawn([process.execPath, CLI_PATH, ...args], {
    cwd: f.root,
    env: f.env,
    stderr: "pipe",
    stdin: "ignore",
    stdout: "pipe",
  });
  const [exitCode, stdout] = await Promise.all([child.exited, new Response(child.stdout).text()]);
  return { exitCode, stdout };
}

afterEach(() => {
  for (const value of fixtures.splice(0)) {
    value.server?.stop(true);
    rmSync(value.root, { force: true, recursive: true });
  }
});

describe("pull requests on self-hosted providers", () => {
  test("a configured GitHub Enterprise host is used through an SSH host alias", async () => {
    const f = await fixture("github", {
      remote: "git@github-work:current/project.git",
      url: "https://github.example.com/current/project/pull/7",
    });
    configure(f, { host: "github.example.com", type: "github" });

    const result = await runPr(f, ["--bump", "patch", "--json"]);

    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.stdout).status).toBe("created");
    const calls = providerCalls(f);
    expect(calls).toContainEqual(["auth", "status", "--hostname", "github.example.com"]);
    const apiCalls = calls.filter((call) => call[0] === "api");
    expect(apiCalls.length).toBeGreaterThan(0);
    for (const call of apiCalls) expect(call.join(" ")).toContain("--hostname github.example.com");
  });

  test("a configured self-managed GitLab host and API URL create the stone", async () => {
    const f = await fixture("gitlab", { remote: GITLAB_REMOTE, url: GITLAB_MR_URL });
    configure(f, { apiUrl: String(f.env.CI_API_V4_URL), type: "gitlab" });
    delete f.env.CI_API_V4_URL;

    const result = await runPr(f, ["--bump", "patch", "--json"]);

    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.stdout).status).toBe("created");
    expect(result.stones[0]?.patch).toEqual(["@fixture/foo", "@fixture/bar"]);
  });

  test("GitLab CI recognises its own server host without configuration", async () => {
    const f = await fixture("gitlab", { remote: GITLAB_REMOTE, url: GITLAB_MR_URL });
    f.env.CI_SERVER_HOST = "gitlab.example.com";

    const result = await runPr(f, ["--bump", "patch", "--json"]);

    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.stdout).status).toBe("created");
  });

  test("a pull request from another host is refused before any stone is written", async () => {
    const f = await fixture("github", {
      remote: "git@github-work:current/project.git",
      url: "https://github.com/current/project/pull/7",
    });
    configure(f, { host: "github.example.com", type: "github" });

    const result = await runPr(f, ["--bump", "patch", "--json"]);

    expect(result.exitCode).toBe(1);
    expect(JSON.parse(result.stdout).error.message).toBe("PR URL does not match this repository");
    expect(result.stones).toEqual([]);
  });

  test("an unknown host without configuration names the host and the provider setting", async () => {
    const f = await fixture("gitlab", { remote: GITLAB_REMOTE, url: GITLAB_MR_URL });

    const result = await runPr(f, ["--bump", "patch", "--json"]);

    expect(result.exitCode).toBe(1);
    const { error } = JSON.parse(result.stdout);
    expect(error._tag).toBe("ProviderNotDetected");
    expect(error.message).toBe("Could not detect the git provider for origin host gitlab.example.com");
    expect(error.hint).toContain('"provider"');
  });

  test("a provider apiUrl is refused for GitHub", async () => {
    const f = await fixture("github", {});
    configure(f, { apiUrl: "https://api.example.com", type: "github" });

    const result = await runPr(f, ["--bump", "patch", "--json"]);

    expect(result.exitCode).toBe(1);
    expect(JSON.parse(result.stdout).error).toMatchObject({
      _tag: "ConfigError",
      causes: ["provider.apiUrl is only used with GitLab"],
    });
  });

  test("actions init generates the configured provider's workflows for an SSH host alias", async () => {
    const f = await fixture("github", { remote: "git@github-work:current/project.git" });
    configure(f, { host: "github.example.com", type: "github" });

    const result = await sis(f, ["actions", "init", "--all", "--dry-run", "--json"]);

    expect(result.exitCode).toBe(0);
    const document = JSON.parse(result.stdout);
    expect(document.provider).toBe("github");
    expect(document.files.map((file: { path: string }) => file.path)).toContain(".github/workflows/sis-release.yml");
  });
});
