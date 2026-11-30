import { describe, expect, test } from "bun:test";
import { PUBLIC_HOSTS, parsePrUrl, parseRemoteUrl, withProviderSettings } from "../../src/providers";
import { createCommitUrl } from "../../src/services/GitRemoteParser";

describe("production git remote parsing", () => {
  test.each([
    ["https://github.com/owner/my.project.git", "github", "owner", "my.project"],
    ["git@github.com:owner/repo.git", "github", "owner", "repo"],
    ["ssh://git@github.com/owner/repo.git", "github", "owner", "repo"],
    ["https://user:token@github.com/owner/repo.git", "github", "owner", "repo"],
    ["https://gitlab.com/group/subgroup/repo.git", "gitlab", "group/subgroup", "repo"],
    ["git@gitlab.com:group/subgroup/nested/repo.git", "gitlab", "group/subgroup/nested", "repo"],
    ["https://bitbucket.org/owner/repo.git", "bitbucket", "owner", "repo"],
    ["git@bitbucket.org:owner/repo.git", "bitbucket", "owner", "repo"],
  ] as const)("parses %s", (url, provider, owner, repo) => {
    expect(parseRemoteUrl(url)).toEqual({ host: PUBLIC_HOSTS[provider], owner, provider, repo });
  });

  test.each([
    ["https://github.com/owner/repo.git", "https://github.com/owner/repo/commit/abc123"],
    ["https://gitlab.com/group/subgroup/repo.git", "https://gitlab.com/group/subgroup/repo/-/commit/abc123"],
    ["https://bitbucket.org/owner/repo.git", "https://bitbucket.org/owner/repo/commits/abc123"],
  ])("generates a commit URL from %s", (url, expected) => {
    const remote = parseRemoteUrl(url ?? "");
    if (!remote) throw new Error("Expected a parsed remote");
    expect(createCommitUrl(remote)("abc123")).toBe(expected);
  });

  test.each([
    "https://github.com.example.org/owner/repo.git",
    "https://example.org/github.com/owner/repo.git",
    "https://gitlab.example.com/group/repo.git",
    "git@github-work:owner/repo.git",
    "not-a-url",
    "",
  ])("rejects unconfigured remote %s", (url) => {
    expect(parseRemoteUrl(url)).toBeNull();
  });
});

describe("configured provider", () => {
  test("an SSH host alias resolves to the configured GitHub Enterprise host", () => {
    const remote = parseRemoteUrl("git@github-work:owner/repo.git", { host: "github.example.com", type: "github" });

    expect(remote).toEqual({ host: "github.example.com", owner: "owner", provider: "github", repo: "repo" });
    if (!remote) throw new Error("Expected a parsed remote");
    expect(createCommitUrl(remote)("abc123")).toBe("https://github.example.com/owner/repo/commit/abc123");
  });

  test.each([
    ["https://gitlab.example.com:8443/group/sub/repo.git", "gitlab.example.com:8443"],
    ["ssh://git@gitlab.example.com:2222/group/sub/repo.git", "gitlab.example.com"],
    ["git@gitlab.example.com:group/sub/repo.git", "gitlab.example.com"],
  ])("self-managed GitLab %s takes its web host from the remote", (url, host) => {
    const remote = parseRemoteUrl(url, { apiUrl: "https://api.example.com/api/v4", type: "gitlab" });

    expect(remote).toEqual({
      apiUrl: "https://api.example.com/api/v4",
      host,
      owner: "group/sub",
      provider: "gitlab",
      repo: "repo",
    });
  });

  test.each(["file:///srv/git/owner/repo.git", "/srv/git/owner/repo.git", "../owner/repo.git"])(
    "never treats the local remote %s as a provider repository",
    (url) => {
      expect(parseRemoteUrl(url, { host: "gitlab.example.com", type: "gitlab" })).toBeNull();
    },
  );

  test("a configured GitHub remote still needs exactly one owner segment", () => {
    expect(parseRemoteUrl("https://github.example.com/a/b/repo.git", { type: "github" })).toBeNull();
  });

  test("fills the host of a recorded remote only for the configured provider type", () => {
    const recorded = { owner: "owner", provider: "github" as const, repo: "repo" };

    expect(withProviderSettings(recorded, { host: "github.example.com", type: "github" }).host).toBe(
      "github.example.com",
    );
    expect(withProviderSettings(recorded, { host: "gitlab.example.com", type: "gitlab" })).toEqual(recorded);
    expect(
      withProviderSettings({ ...recorded, host: "kept.example.com" }, { host: "x.example", type: "github" }).host,
    ).toBe("kept.example.com");
  });
});

describe("parsePrUrl", () => {
  test.each([
    ["https://github.com/owner/my.project/pull/42", "github", "owner", "my.project"],
    ["https://gitlab.com/group/subgroup/repo/-/merge_requests/42", "gitlab", "group/subgroup", "repo"],
    [
      "https://gitlab.com/group/subgroup/nested/repo/-/merge_requests/42/diffs",
      "gitlab",
      "group/subgroup/nested",
      "repo",
    ],
    ["https://bitbucket.org/owner/repo/pull-requests/42?tab=diff", "bitbucket", "owner", "repo"],
  ] as const)("parses %s", (url, provider, owner, repo) => {
    expect(parsePrUrl(url)).toEqual({ host: PUBLIC_HOSTS[provider], number: 42, owner, provider, repo });
  });

  test("accepts a pull request on the repository's own configured host", () => {
    const remote = { host: "gitlab.example.com:8443", owner: "group", provider: "gitlab" as const, repo: "repo" };

    expect(parsePrUrl("https://gitlab.example.com:8443/group/repo/-/merge_requests/7", remote)).toEqual({
      host: "gitlab.example.com:8443",
      number: 7,
      owner: "group",
      provider: "gitlab",
      repo: "repo",
    });
    expect(parsePrUrl("https://gitlab.example.com/group/repo/-/merge_requests/7", remote)).toBeNull();
  });

  test.each([
    "https://github.com.example.org/owner/repo/pull/42",
    "https://example.org/github.com/owner/repo/pull/42",
    "https://github.com/owner/repo/pull/42abc",
    "https://github.com/owner/repo/pull/0",
    "https://github.com/owner/repo/pull/99999999999999999999",
    "ssh://github.com/owner/repo/pull/42",
    "not-a-url",
  ])("rejects unrelated or malformed URL %s", (url) => {
    expect(parsePrUrl(url)).toBeNull();
  });
});
