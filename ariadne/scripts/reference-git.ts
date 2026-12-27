import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { inputFile, loadSource, plain, type Query } from "./reference-kit";

type Asked = { directory: string; questions: [name: string, ...args: unknown[]][] };
export type Ask = (root: string, ...args: never[]) => unknown;

const GIT_LOG = "git.log";

const compare = (left: string, right: string): number => Number(left > right) - Number(left < right);

function shown(value: unknown): string {
  if (value === undefined) return "nothing";
  if (value === null || typeof value !== "object" || Array.isArray(value)) return JSON.stringify(value);
  return JSON.stringify(Object.entries(value).sort(([left], [right]) => compare(left, right)));
}

async function answered(run: () => unknown): Promise<string> {
  try {
    return `ok ${shown(await run())}`;
  } catch (error) {
    if (!(error instanceof Error)) throw error;
    const hint = "hint" in error ? ` | ${JSON.stringify(error.hint ?? "")}` : "";
    return `refused ${JSON.stringify(error.message)}${hint}`;
  }
}

function commandsRun(): string {
  const log = join(process.cwd(), GIT_LOG);
  if (!existsSync(log)) return "";
  const text = readFileSync(log, "utf8");
  rmSync(log);
  return text;
}

async function asks(): Promise<Record<string, Ask>> {
  const repo = await loadSource("services/repo.ts");
  const places = await loadSource("services/git-locations.ts");
  const { copyGit } = await loadSource("services/review/copy-git.ts");
  const history = await loadSource("services/task-history.ts");
  const { indexDirectoryPrefix } = await loadSource("services/temporary.ts");
  return {
    ...repo,
    ...history,
    changedLines: (root: string, args: string[], allowedExitCodes: number[], stdin?: string) =>
      repo.runGit(root, args, { allowedExitCodes, stdin }),
    copyHash: (root: string, settings: [string, string][], excludes: string[]) =>
      repo.treeHash(root, excludes, copyGit(settings)),
    gitErrors: (_root: string, text: string) => repo.gitErrors(text),
    gitLocations: (root: string) => places.gitLocations(root),
    indexDirectoryPrefix: (root: string, place: string) => indexDirectoryPrefix(place || root),
    linkedRoots: (root: string) => places.worktreeRoots(places.repositoryDirectory(root) ?? root).sort(compare),
    listedRoots: (root: string) => repo.worktreeRoots(root),
    readBlobs: (root: string, names: string[]) => repo.readBlobs(root, names),
    repositoryDirectory: (root: string) => places.repositoryDirectory(root),
    resolvedBlobs: async (root: string, names: string[]) => {
      const found = await repo.runGit(root, ["rev-parse", ...names]);
      return repo.readBlobs(root, found.stdout.trim().split("\n"));
    },
  };
}

export async function answersTo(known: Record<string, Ask>, ordered = (log: string): string => log): Promise<string> {
  const lines: string[] = [];
  for (const { directory, questions } of JSON.parse(inputFile(0)) as Asked[]) {
    const root = join(process.cwd(), directory);
    for (const [name, ...args] of questions) {
      const ask = known[name];
      if (!ask) throw new Error(`No question ${name}`);
      lines.push(
        `${directory} ${name} ${JSON.stringify(args)}`,
        await answered(() => ask(root, ...(args as never[]))),
        ordered(commandsRun()),
      );
    }
  }
  return plain(lines.join("\n"));
}

export const gitQueries: Record<string, Query> = { "git-answers": async () => answersTo(await asks()) };
