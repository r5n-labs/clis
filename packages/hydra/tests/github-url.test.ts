import { describe, expect, test } from "bun:test";
import { describeGitHubTarget, type GitHubTarget, parseGitHubUrl } from "../src/providers/github-url";

const CLIS: GitHubTarget = { kind: "repo", owner: "r5n-labs", repo: "clis" };
const ORG: GitHubTarget = { kind: "org", org: "r5n-labs" };

describe("parseGitHubUrl", () => {
  test.each<[string, GitHubTarget, string]>([
    ["https://github.com/r5n-labs/clis", CLIS, "r5n-labs/clis"],
    ["https://github.com/r5n-labs/clis.git", CLIS, "r5n-labs/clis"],
    ["https://github.com/owner/my.repo", { kind: "repo", owner: "owner", repo: "my.repo" }, "owner/my.repo"],
    ["https://github.com/r5n-labs/clis/", CLIS, "r5n-labs/clis"],
    ["https://github.com/r5n-labs/", ORG, "r5n-labs"],
    ["https://github.com/r5n-labs/clis?tab=readme", CLIS, "r5n-labs/clis"],
    ["https://github.com/r5n-labs#section", ORG, "r5n-labs"],
    ["https://github.com/r5n-labs", ORG, "r5n-labs"],
    ["http://github.com/r5n-labs/clis", CLIS, "r5n-labs/clis"],
    ["https://www.github.com/r5n-labs", ORG, "r5n-labs"],
  ])("parses %p and describes the target as %p", (url, target, described) => {
    expect(parseGitHubUrl(url)).toEqual(target);
    expect(describeGitHubTarget(target)).toBe(described);
  });

  test.each([
    ["", "Invalid GitHub URL"],
    ["r5n-labs/clis", "Invalid GitHub URL"],
    ["https://gitlab.com/r5n-labs/clis", "host must be github.com"],
    ["https://github.com.evil.com/r5n-labs/clis", "host must be github.com"],
    ["ssh://github.com/r5n-labs/clis", "expected http(s)"],
    ["https://github.com", "Invalid GitHub URL"],
    ["https://github.com/", "Invalid GitHub URL"],
    ["https://github.com/a/b/c", "Invalid GitHub URL"],
    ["https://github.com/r5n-labs/clis/tree/develop", "Invalid GitHub URL"],
    ["https://example.com/foo", "https://example.com/foo"],
  ])("refuses %p with a message containing %p", (url, message) => {
    expect(() => parseGitHubUrl(url)).toThrow(message);
  });
});
