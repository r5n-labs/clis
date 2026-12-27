import { createHash } from "node:crypto";
import fs from "node:fs";
import { join } from "node:path";
import { inputFile, inputLines, loadSource, type Query } from "./reference-kit";

type Side = { mode: string; text: string };
type Launcher = { link: boolean; manifests: string[]; path: string };
type CopyCourse = { base: string; directory: string; reviewer: string; vars: Record<string, string> };
type Offer = { candidates: unknown[]; included: number; snapshot: { id: string; verdictFile: string } };
type State = { configured: string; directory: string };
type Finding = { file: string | null; line: number | null; severity: string; summary: string };
type Verdict = { extras: Record<string, unknown>; problem: string | null; verdict: { findings: Finding[] } | null };
type Prompt = { argus?: unknown; history: unknown[] } & Record<string, unknown>;

const SNAPSHOT_IDENTITY = {
  GIT_AUTHOR_DATE: "@0 +0000",
  GIT_AUTHOR_EMAIL: "ari@localhost",
  GIT_AUTHOR_NAME: "ari",
  GIT_COMMITTER_DATE: "@0 +0000",
  GIT_COMMITTER_EMAIL: "ari@localhost",
  GIT_COMMITTER_NAME: "ari",
};
const WHOLE_PROMPT_BYTES = 4000;

const refusal = (error: unknown): string => {
  if (!(error instanceof Error)) throw error;
  const { _tag, hint } = error as { _tag?: string; hint?: string } & Error;
  return `refused ${JSON.stringify([_tag ?? "Error", error.message, hint ?? ""])}`;
};

async function reviewed({ base, directory: place, reviewer }: CopyCourse): Promise<string[]> {
  const { requireCopyOutside, withholdAgentConfig } = await loadSource("services/review/copy.ts");
  const { copyGit, copySettings, settingArguments } = await loadSource("services/review/copy-git.ts");
  const { withIsolatedRepository } = await loadSource("services/review/isolated-repository.ts");
  const { withBaseWorktree } = await loadSource("services/base-worktree.ts");
  const { runGit, treeHash } = await loadSource("services/repo.ts");
  const root = join(process.cwd(), place);
  const shown: string[] = [];
  const prepareAndUse = async (directory: string, snapshot: string, git: unknown, settings: unknown) => {
    await withholdAgentConfig(git, directory, base, snapshot);
    const prepared = await treeHash(directory, [], git);
    await withIsolatedRepository(git, settings, directory, snapshot, async () => {
      const seen = Bun.spawnSync(["sh", "-euc", reviewer, "sh"], { cwd: directory, stderr: "inherit" });
      shown.push(seen.stdout.toString());
    });
    return (await treeHash(directory, [], git)) !== prepared;
  };
  try {
    requireCopyOutside(root);
    const words = ["commit-tree", "--no-gpg-sign", await treeHash(root, []), "-p", base];
    const message = ["-m", "ari review snapshot of task"];
    const snapshot = (await runGit(root, [...words, ...message], { env: SNAPSHOT_IDENTITY })).stdout.trim();
    const settings = await copySettings(root);
    const git = copyGit(settings);
    const use = (directory: string) => prepareAndUse(directory, snapshot, git, settings);
    shown.push(`changed ${await withBaseWorktree(root, snapshot, use, settingArguments(settings))}`);
  } catch (error) {
    shown.push(refusal(error));
  }
  return shown;
}

async function copies(): Promise<string> {
  const [courses, aftermath] = JSON.parse(inputFile(0)) as [CopyCourse[], string];
  const log = join(process.cwd(), "git.log");
  const lines: string[] = [];
  for (const course of courses) {
    const root = join(process.cwd(), course.directory);
    const usual = { ...process.env };
    for (const [name, value] of Object.entries(course.vars)) process.env[name] = value.replaceAll("{root}", root);
    fs.rmSync(log, { force: true });
    lines.push(`# ${course.directory.split("/")[1]}`, ...(await reviewed(course)));
    lines.push(fs.existsSync(log) ? fs.readFileSync(log, "utf8") : "");
    for (const name of Object.keys(course.vars)) delete process.env[name];
    Object.assign(process.env, usual);
    lines.push(Bun.spawnSync(["sh", "-euc", aftermath, "sh"], { cwd: root, stderr: "inherit" }).stdout.toString());
  }
  const left = fs.readdirSync(process.cwd()).filter((name) => /^ari-(?:base|index)-/.test(name));
  return [...lines, `left ${left.length}`]
    .join("\n")
    .replaceAll(join(process.cwd(), "typescript"), "<dir>")
    .replaceAll(process.cwd(), "<home>")
    .replaceAll(/ari-base-\w{6}/g, "ari-base-<x>");
}

export const reviewQueries: Record<string, Query> = {
  "argus-answers": async () => {
    const { readAnswers } = await loadSource("services/review/argus-answers.ts");
    return inputLines<{ offered: [string, string][]; written?: unknown }>(({ offered, written }) =>
      JSON.stringify(readAnswers(written, new Map(offered))),
    );
  },
  "argus-offers": async () => {
    const { offeredIds, readOffer } = await loadSource("services/review/argus-offer.ts");
    const stateDirectory = fs.realpathSync(join(process.cwd(), "state"));
    const location = { configPath: join(stateDirectory, "config.json"), stateDirectory };
    const lines = inputLines<Offer>(({ candidates, included, snapshot }) => {
      const read = readOffer(snapshot, candidates, location);
      if (typeof read === "string") return JSON.stringify(read);
      return JSON.stringify([read, [...offeredIds(read.candidates, included)]]);
    });
    return lines.replaceAll(stateDirectory, "<state>").replaceAll(process.cwd(), "<home>");
  },
  "argus-outputs": async () => {
    const { readArgusOutput, singleLine } = await loadSource("services/review/argus-report.ts");
    return inputLines<{ changed: string[]; limit: number; stdout: string; text: string }>(
      ({ changed, limit, stdout, text }) =>
        JSON.stringify([readArgusOutput(stdout, new Set(changed)), singleLine(text, limit)]),
    );
  },
  "argus-sections": async () => {
    const { argusSection } = await loadSource("services/review/argus-prompt.ts");
    return inputLines<{ candidates: unknown[]; maxBytes: number }>(({ candidates, maxBytes }) =>
      JSON.stringify(argusSection(candidates, maxBytes)),
    );
  },
  "argus-states": async () => {
    const { locateArgusConfig, requireQuietState } = await loadSource("services/review/argus-state.ts");
    const lines: string[] = [];
    for (const { configured, directory } of JSON.parse(inputFile(0)) as State[]) {
      const root = join(process.cwd(), directory);
      const { location, problem } = locateArgusConfig(root, configured.replace("{home}", process.cwd()));
      const quiet = location === null ? "" : await requireQuietState(root, location).then(() => "quiet", refusal);
      lines.push(JSON.stringify([location, problem, quiet]));
    }
    return lines.join("\n").replaceAll(fs.realpathSync(process.cwd()), "<home>").replaceAll(process.cwd(), "<home>");
  },
  "imported-paths": async () => {
    const { importedPaths } = await loadSource("domain/instruction-imports.ts");
    return inputLines<string>((text) => JSON.stringify(importedPaths(text)));
  },
  launchers: async () => {
    const { isLauncher } = await loadSource("services/review/copy-launchers.ts");
    return inputLines<Launcher>(({ link, manifests, path }) => String(isLauncher(path, link, new Set(manifests))));
  },
  "review-copies": copies,
  "review-manifests": async () => {
    const { changedManifests } = await loadSource("services/review/copy-launchers.ts");
    const lines: string[] = [];
    for (const [base, snapshot] of JSON.parse(inputFile(0)) as [Side, Side][]) {
      const texts = [base.text, snapshot.text];
      const git = async (_: string, args: string[]) => ({ stdout: texts[Number(args[2])] ?? "" });
      const change = { base: { ...base, oid: "0" }, folded: "package.json", snapshot: { ...snapshot, oid: "1" } };
      lines.push(String((await changedManifests(git, "", [change])).size));
    }
    return lines.join("\n");
  },
  "review-prompts": async () => {
    const { peopleAnswers, reviewPrompt } = await loadSource("services/review/prompt.ts");
    return inputLines<Prompt>((given) => {
      const { argus, prompt } = reviewPrompt({ ...given, answers: peopleAnswers(given.history) });
      const digest = createHash("sha256").update(prompt).digest("hex");
      const shown = Buffer.byteLength(prompt) <= WHOLE_PROMPT_BYTES ? prompt : digest;
      return JSON.stringify([Buffer.byteLength(prompt), shown, argus]);
    });
  },
  "review-verdicts": async () => {
    const { blockingFindings, describeFinding, parseVerdict } = await loadSource("services/review/verdict.ts");
    return inputLines<{ keys: string[]; output: string }>(({ keys, output }) => {
      const parsed: Verdict = parseVerdict(output, keys);
      const { verdict } = parsed;
      const words = verdict === null ? [] : [verdict.findings.map(describeFinding), blockingFindings(verdict).length];
      return JSON.stringify([parsed.problem, verdict, parsed.extras, ...words]);
    });
  },
};
