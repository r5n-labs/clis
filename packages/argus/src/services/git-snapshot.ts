import { Exit, FAILURE_EXIT_CODE } from "@r5n/cli-core";
import type { GitSnapshot } from "../domain/source-target";

const GIT_SUCCESS = 0;
export const GIT_DIFFERENCES = 1;
const LINE_FEED = 0x0a;
const BLOB_HEADER = /^([a-f0-9]+) (\w+) (\d+)$/;
const DECIMAL_RADIX = 10;
const GIT_ENV = { GIT_OPTIONAL_LOCKS: "0", GIT_TERMINAL_PROMPT: "0" };

async function executeGit(root: string, args: string[]) {
  const result = Bun.spawn(["git", ...args], {
    cwd: root,
    stdout: "pipe",
    stderr: "pipe",
    env: { ...process.env, ...GIT_ENV },
  });
  const [stdout, stderr, code] = await Promise.all([
    new Response(result.stdout).text(),
    new Response(result.stderr).text(),
    result.exited,
  ]);
  return { stdout, stderr, code };
}

type GitFailure = { message: string; hint: string };

const CHANGES_FAILURE: GitFailure = {
  message: "Cannot collect changes",
  hint: "Check that the project is inside a Git repository and that git works there",
};

function gitError(args: readonly string[], code: number, stderr: string, failure: GitFailure): Exit {
  const output = stderr.trim();
  return new Exit(`${failure.message}: git ${args.join(" ")} exited with ${code}`, failure.hint, FAILURE_EXIT_CODE, {
    cause: new Error(output || "git printed no error"),
  });
}

export async function git(
  root: string,
  args: string[],
  acceptedCode = GIT_SUCCESS,
  failure: GitFailure = CHANGES_FAILURE,
): Promise<string> {
  const { stdout, stderr, code } = await executeGit(root, args);
  if (code !== GIT_SUCCESS && code !== acceptedCode) throw gitError(args, code, stderr, failure);
  return stdout;
}

export async function readBlobs(root: string, ids: readonly string[]): Promise<Map<string, string>> {
  const blobs = new Map<string, string>();
  if (!ids.length) return blobs;
  const child = Bun.spawn(["git", "cat-file", "--batch"], {
    cwd: root,
    stdin: "pipe",
    stdout: "pipe",
    stderr: "pipe",
    env: { ...process.env, ...GIT_ENV },
  });
  const finished = Promise.all([
    new Response(child.stdout).arrayBuffer(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  child.stdin.write(`${ids.join("\n")}\n`);
  await child.stdin.end();
  const [output, stderr, code] = await finished;
  if (code !== GIT_SUCCESS)
    throw gitError(["cat-file", "--batch"], code, stderr, {
      message: "Cannot read baseline files",
      hint: "Check that the base revision is complete in this clone",
    });
  const bytes = Buffer.from(output);
  let offset = 0;
  for (const id of ids) {
    const end = bytes.indexOf(LINE_FEED, offset);
    const header = BLOB_HEADER.exec(bytes.toString("utf8", offset, end < 0 ? bytes.length : end));
    if (end < 0 || header?.[1] !== id || header[2] !== "blob")
      throw new Exit(`Cannot read baseline blob ${id}`, "Check that the base revision is complete in this clone");
    const start = end + 1;
    const size = Number.parseInt(header[3] ?? "", DECIMAL_RADIX);
    blobs.set(id, bytes.toString("utf8", start, start + size));
    offset = start + size + 1;
  }
  return blobs;
}

export async function captureGitSnapshot(root: string, base: string): Promise<GitSnapshot> {
  const commit = (
    await git(root, ["rev-parse", "--verify", "--end-of-options", `${base}^{commit}`], GIT_SUCCESS, {
      message: `Cannot resolve the base revision ${base}`,
      hint: "Pass --base a commit, branch or tag that exists in this repository, for example --base HEAD",
    })
  ).trim();
  const [prefix, entries, others, fileMode, changed] = await Promise.all([
    git(root, ["rev-parse", "--show-prefix"]),
    git(root, ["ls-files", "--stage", "-t", "-z"]),
    git(root, ["ls-files", "--others", "--exclude-standard", "-z"]),
    git(root, ["config", "--bool", "--get", "core.filemode"], GIT_DIFFERENCES),
    git(root, [
      "diff",
      "--relative",
      "--no-renames",
      "--no-ext-diff",
      "--no-textconv",
      "--name-only",
      "-z",
      commit,
      "--",
      ".",
    ]),
  ]);
  const tracked = new Map<string, string>();
  const skipWorktree = new Set<string>();
  for (const record of entries.split("\0")) {
    const match = /^(\w) (\d+) [a-f0-9]+ \d\t([\s\S]+)$/.exec(record);
    if (!match?.[2] || !match[3]) continue;
    tracked.set(match[3], match[2]);
    if (match[1] === "S") skipWorktree.add(match[3]);
  }
  return {
    commit,
    prefix: prefix.replace(/\n$/, ""),
    changed: new Set(changed.split("\0").filter(Boolean)),
    tracked,
    untracked: new Set(others.split("\0").filter(Boolean)),
    skipWorktree,
    honourFileMode: fileMode.trim() !== "false",
  };
}
