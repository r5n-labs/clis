import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCommandShim, runProviderCall } from "../helpers/command-shim";

const PR_RESPONSE = {
  base: { ref: "develop" },
  body: "",
  head: { ref: "sisyphus/release" },
  html_url: "https://github.com/current/project/pull/9",
  labels: [],
  merge_commit_sha: null,
  merged: false,
  number: 9,
  title: "release",
  user: { login: "bot" },
};

const roots: string[] = [];

function fixture() {
  const root = mkdtempSync(join(tmpdir(), "sisyphus-providers-"));
  roots.push(root);
  return { root, shim: createCommandShim(root, ["gh", "glab"]) };
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { force: true, recursive: true });
});

describe("GitHubProvider", () => {
  test("a failed default-branch lookup fails instead of guessing main", async () => {
    const { root, shim } = fixture();
    shim.rules([{ contains: ["gh", "api"], exitCode: 1, stderr: "HTTP 502: Bad Gateway" }]);

    const run = await runProviderCall(root, shim.env, "github", "return provider.getDefaultBranch();");

    expect(run.result).toBeUndefined();
    expect(run.error?.tag).toBe("ProviderRequestFailed");
    expect(run.error?.message).toContain("current/project");
    expect(run.error?.message).toContain("HTTP 502");
  });

  test("a failed pull request lookup fails instead of reporting no pull request", async () => {
    const { root, shim } = fixture();
    shim.rules([{ contains: ["gh", "pr", "list"], exitCode: 1, stderr: "API rate limit exceeded" }]);

    const failed = await runProviderCall(
      root,
      shim.env,
      "github",
      'return provider.findPr({ head: "sisyphus/release" });',
    );
    expect(failed.error?.tag).toBe("ProviderRequestFailed");

    shim.rules([{ contains: ["gh", "pr", "list"], stdout: "[]" }]);
    const empty = await runProviderCall(
      root,
      shim.env,
      "github",
      'return provider.findPr({ head: "sisyphus/release" });',
    );
    expect(empty.error).toBeUndefined();
    expect(empty.result).toBeNull();
  });

  test("every repository-scoped gh call targets the origin repository", async () => {
    const { root, shim } = fixture();
    shim.rules([
      { contains: ["gh", "pr", "list"], stdout: "[]" },
      { contains: ["gh", "api", "repos/current/project"], stdout: "develop\n" },
    ]);

    const run = await runProviderCall(
      root,
      shim.env,
      "github",
      `await provider.getDefaultBranch();
       await provider.findPr({ head: "sisyphus/release" });
       await provider.updatePr(9, { title: "release" });
       await provider.ensureLabelExists("sisyphus-release");
       await provider.deleteRelease("pkg@1.0.0");
       await provider.createRelease({ notes: "n", tag: "pkg@1.0.0", title: "t" });`,
    );

    expect(run.error).toBeUndefined();
    const calls = shim.calls();
    expect(calls).toHaveLength(6);
    for (const call of calls) {
      const args = call.join(" ");
      expect(args.includes("--repo current/project") || args.includes(" api repos/current/project")).toBe(true);
    }
  });

  test("checks authentication for github.com only", async () => {
    const { root, shim } = fixture();

    await runProviderCall(root, shim.env, "github", "return provider.ensureAvailable();");

    expect(shim.calls()).toContainEqual(["gh", "auth", "status", "--hostname", "github.com"]);
  });

  test("creating a pull request keeps gh output off the CLI's stdout", async () => {
    const { root, shim } = fixture();
    shim.rules([
      { contains: ["gh", "api", "repos/current/project/pulls", "POST"], stdout: '{"number":9,"url":"x"}\n' },
      { contains: ["gh", "api", "repos/current/project/issues/9/labels"], stdout: '[{"name":"sisyphus-release"}]\n' },
      { contains: ["gh", "api", "repos/current/project/pulls/9"], stdout: JSON.stringify(PR_RESPONSE) },
    ]);

    const run = await runProviderCall(
      root,
      shim.env,
      "github",
      `const pr = await provider.createPr({ base: "develop", body: "b", head: "sisyphus/release", labels: ["sisyphus-release"], title: "release" });
       return pr.number;`,
    );

    expect(run.result).toBe(9);
    expect(run.stdout).toBe(`RESULT ${JSON.stringify({ result: 9 })}\n`);
  });

  test("a failed pull request commit lookup fails instead of reporting no commits", async () => {
    const { root, shim } = fixture();
    shim.rules([
      { contains: ["gh", "api", "repos/current/project/pulls/9/commits"], exitCode: 1, stderr: "HTTP 403: Forbidden" },
    ]);

    const run = await runProviderCall(root, shim.env, "github", "return provider.getPrCommits(9);");

    expect(run.result).toBeUndefined();
    expect(run.error?.tag).toBe("ProviderRequestFailed");
    expect(run.error?.message).toBe("Failed to fetch PR #9 commits on current/project: HTTP 403: Forbidden");
  });

  test("a failed pull request file lookup reports gh's error", async () => {
    const { root, shim } = fixture();
    shim.rules([
      { contains: ["gh", "api", "repos/current/project/pulls/9/files"], exitCode: 1, stderr: "HTTP 404: Not Found" },
    ]);

    const run = await runProviderCall(root, shim.env, "github", "return provider.getPrFiles(9);");

    expect(run.error?.tag).toBe("ProviderRequestFailed");
    expect(run.error?.message).toBe("Failed to fetch PR #9 files on current/project: HTTP 404: Not Found");
  });

  test("a failed release creation names the release and gh's error", async () => {
    const { root, shim } = fixture();
    shim.rules([{ contains: ["gh", "release", "create"], exitCode: 1, stderr: "HTTP 422: Validation Failed" }]);

    const run = await runProviderCall(
      root,
      shim.env,
      "github",
      'return provider.createRelease({ notes: "n", tag: "pkg@1.0.0", title: "t" });',
    );

    expect(run.error?.tag).toBe("ProviderRequestFailed");
    expect(run.error?.message).toBe(
      "Failed to create release pkg@1.0.0 on current/project: HTTP 422: Validation Failed",
    );
  });

  test("marks provider releases of prerelease versions as prereleases", async () => {
    const { root, shim } = fixture();

    await runProviderCall(
      root,
      shim.env,
      "github",
      `await provider.createRelease({ notes: "n", prerelease: true, tag: "pkg@2.0.0-beta.0", title: "t" });
       await provider.createRelease({ notes: "n", prerelease: false, tag: "pkg@1.0.0", title: "t" });`,
    );

    const [beta, stable] = shim.calls();
    expect(beta).toContain("--prerelease");
    expect(stable).not.toContain("--prerelease");
  });
});

describe("GitLabProvider", () => {
  test("uses the glab token of the API host, never another configured host", async () => {
    const { root, shim } = fixture();
    const authorizations: (string | null)[] = [];
    using server = Bun.serve({
      fetch(request) {
        authorizations.push(request.headers.get("authorization"));
        return Response.json({ default_branch: "develop" });
      },
      port: 0,
    });
    const apiUrl = `${String(server.url).replace(/\/$/, "")}/api/v4`;
    const host = new URL(apiUrl).hostname;
    shim.rules([
      { contains: ["glab", "--hostname", host], stderr: `${host}\n  ✓ Token found: right-token\n` },
      { contains: ["glab"], stderr: "internal.example\n  ✓ Token found: other-host-token\n" },
    ]);
    const env = { ...shim.env, CI_API_V4_URL: apiUrl, CI_JOB_TOKEN: "", GITLAB_TOKEN: "" };

    const run = await runProviderCall(
      root,
      env,
      "gitlab",
      "await provider.ensureAvailable(); return provider.getDefaultBranch();",
    );

    expect(run.result).toBe("develop");
    expect(authorizations).toEqual(["Bearer right-token"]);
  });

  test("a failed default-branch lookup fails instead of guessing main", async () => {
    const { root, shim } = fixture();
    using server = Bun.serve({ fetch: () => new Response("Bad Gateway", { status: 502 }), port: 0 });
    const env = { ...shim.env, CI_API_V4_URL: String(server.url).replace(/\/$/, ""), GITLAB_TOKEN: "synthetic" };

    const run = await runProviderCall(
      root,
      env,
      "gitlab",
      "await provider.ensureAvailable(); return provider.getDefaultBranch();",
    );

    expect(run.result).toBeUndefined();
    expect(run.error?.tag).toBe("ProviderRequestFailed");
    expect(run.error?.message).toContain("502");
  });
});
