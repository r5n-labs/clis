import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { git } from "@r5n/cli-core/testing";
import { createRollCommand } from "../../src/commands/roll";
import type { GitProvider } from "../../src/providers";
import { runCommand } from "./context";
import { makeConfig, PACKAGE_NAME } from "./release-orchestrator";
import { type RollArgs, type RollJsonOutcome, runRollJson } from "./roll";

export const RELEASE_BRANCH = "sisyphus/release";
export const BASE_BRANCH = "main";
export const RELEASE_TITLE = `chore(release): ${PACKAGE_NAME}@1.0.1`;
export const SHORT_SHA_LENGTH = 7;

const PR_NUMBER = 42;
const PR_URL = "https://example.invalid/pull/42";
const PR_ARGS: RollArgs = { abort: false, pr: true, publishOnly: false, resume: false, yes: false };

export type CreatedPr = { body: string; title: string };

export type RecordingProvider = { created: CreatedPr[]; provider: GitProvider };

export type PreparedRelease = { commit: string; timestamp: string };

export type ReleasePrDocument = {
  carried?: { commit: string; packages: { name: string; version: string }[]; reason: string; timestamp: string };
  packages?: { name: string; newVersion?: string; version: string }[];
  pr?: { number: number; url: string };
  status: string;
  stones?: string[];
  title?: string;
};

export function recordingProvider(): RecordingProvider {
  const created: CreatedPr[] = [];
  const provider: Pick<GitProvider, "createPr" | "ensureLabelExists" | "findPr" | "getDefaultBranch" | "updatePr"> = {
    createPr: async ({ body, title }) => {
      created.push({ body, title });
      return {
        author: "sisyphus",
        baseBranch: BASE_BRANCH,
        body,
        headBranch: RELEASE_BRANCH,
        labels: [],
        mergeCommitSha: null,
        merged: false,
        number: PR_NUMBER,
        title,
        url: PR_URL,
      };
    },
    ensureLabelExists: async () => {},
    findPr: async () => null,
    getDefaultBranch: async () => BASE_BRANCH,
    updatePr: async () => {},
  };
  return { created, provider: provider as GitProvider };
}

export async function rollPr(root: string, recording: RecordingProvider, dryRun = false): Promise<ReleasePrDocument> {
  const [document] = await runCommand(
    createRollCommand(async () => recording.provider),
    { args: { ...PR_ARGS, dryRun }, config: makeConfig(root), positionals: {} },
  );
  return document as ReleasePrDocument;
}

export function shortSha(commit: string): string {
  return commit.slice(0, SHORT_SHA_LENGTH);
}

export async function landCommit(root: string, files: Record<string, string>, message: string): Promise<string> {
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  }
  await Bun.$`git add -A`.cwd(root).quiet();
  await Bun.$`git commit -q --no-verify -m ${message}`.cwd(root).quiet();
  await Bun.$`git push -q origin HEAD:${BASE_BRANCH}`.cwd(root).quiet();
  return git(root, "rev-parse", "HEAD");
}

export async function squashMergeRelease(
  root: string,
  title = RELEASE_TITLE,
  amend: () => void | Promise<void> = () => {},
): Promise<string> {
  await Bun.$`git merge -q --squash ${RELEASE_BRANCH}`.cwd(root).quiet();
  await amend();
  await Bun.$`git add -A`.cwd(root).quiet();
  await Bun.$`git commit -q --no-verify -m ${title}`.cwd(root).quiet();
  await Bun.$`git push -q origin HEAD:${BASE_BRANCH}`.cwd(root).quiet();
  return git(root, "rev-parse", "HEAD");
}

export async function preparedTimestamp(root: string, revision = RELEASE_BRANCH): Promise<string> {
  const config = JSON.parse(await git(root, "show", `${revision}:.sisyphus/config.json`));
  return config.currentRelease.timestamp;
}

export async function prepareStaleRelease(
  root: string,
  recording: RecordingProvider,
  amend?: () => void | Promise<void>,
): Promise<PreparedRelease> {
  await rollPr(root, recording);
  const timestamp = await preparedTimestamp(root);
  await landCommit(root, { "unrelated.txt": "changed after the cut\n" }, "ci: change an unrelated file");
  return { commit: await squashMergeRelease(root, RELEASE_TITLE, amend), timestamp };
}

export async function prepareSoundRelease(root: string, recording: RecordingProvider): Promise<PreparedRelease> {
  await rollPr(root, recording);
  const timestamp = await preparedTimestamp(root);
  return { commit: await squashMergeRelease(root), timestamp };
}

export function publishOnlyPreview(root: string): Promise<RollJsonOutcome> {
  return runRollJson(makeConfig(root), { dryRun: true, npm: false, publishOnly: true, tags: true });
}

export async function originRefs(remote: string): Promise<string> {
  return git(remote, "for-each-ref", "--format=%(refname) %(objectname)");
}

export async function worktreeCount(root: string): Promise<number> {
  const list = await git(root, "worktree", "list", "--porcelain");
  return list.split("\n").filter((line) => line.startsWith("worktree ")).length;
}

export function writeExtraArchivedStone(root: string, timestamp: string): string {
  const path = `.sisyphus/released/${timestamp}/0002-extra.json`;
  writeFileSync(join(root, path), `${JSON.stringify({ id: "0002-extra", message: "extra", patch: [PACKAGE_NAME] })}\n`);
  return path;
}

export function allowLocalSubmodules(): () => void {
  const count = Number(process.env.GIT_CONFIG_COUNT ?? 0);
  process.env[`GIT_CONFIG_KEY_${count}`] = "protocol.file.allow";
  process.env[`GIT_CONFIG_VALUE_${count}`] = "always";
  process.env.GIT_CONFIG_COUNT = String(count + 1);
  return () => {
    delete process.env[`GIT_CONFIG_KEY_${count}`];
    delete process.env[`GIT_CONFIG_VALUE_${count}`];
    process.env.GIT_CONFIG_COUNT = String(count);
  };
}
