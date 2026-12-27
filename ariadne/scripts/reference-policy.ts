import { join, resolve } from "node:path";
import { inputFile, inputLines, loadSource, plain, type Query } from "./reference-kit";

type Command = Record<"documents" | "expanded" | "inputs" | "outputs" | "words", string[]>;
type Names = { exported: ReadonlySet<string>; names: ReadonlyMap<string, string> };
type Placed = Names & { closer: number | null; command: Command; nested: boolean; place: unknown };
type Step = { hiddenOutput: boolean; resolved: boolean; targets: { kind: string; path: string }[] };
type Question = [cwd: string, kind: "edit" | "shell", text: string];
type Group = { fresh: boolean; home: string; questions: Question[]; run: boolean };

const DIRECTORY = "<dir>";
const WORK = "work";
const PROJECTS = [WORK, "other"];
const EVAL = "eval";
const GIT = "git";
const ASSIGNED = ["A=1", "B+=1", "_c=a$(b)", "y="];
const ASSIGNMENT = /^[A-Za-z_]\w*\+?=/;
const RUN_VARIABLE = "ARI_RUN";
const RUN_ID = "20261216T120000000Z";

const LEVELS = "/a".repeat(16);
const deep = join(process.cwd(), LEVELS);

const here = (text: string): string => text.replaceAll(DIRECTORY, deep);
const shownHere = (text: string): string => plain(text.replaceAll(deep, DIRECTORY));

const compare = ([left]: [string, unknown], [right]: [string, unknown]): number =>
  Number(left > right) - Number(left < right);

const shownNames = ({ exported, names }: Names): unknown => [
  [...names].sort(compare),
  [...exported].sort((left, right) => compare([left, null], [right, null])),
];

async function decided(decision: Promise<unknown>): Promise<string> {
  try {
    return `ok ${JSON.stringify(await decision)}`;
  } catch (error) {
    if (!(error instanceof Error)) throw error;
    const hint = "hint" in error ? ` | ${JSON.stringify(error.hint ?? "")}` : "";
    return `refused ${JSON.stringify(error.message)}${hint}`;
  }
}

export const policyQueries: Record<string, Query> = {
  "policy-decisions": async () => {
    const { projectFinder } = await loadSource("services/hooks/projects.ts");
    const { shellDecision } = await loadSource("services/hooks/shell-policy.ts");
    const { editProblem } = await loadSource("services/hooks/write-policy.ts");
    const lines: string[] = [];
    for (const { fresh, home, questions, run } of JSON.parse(inputFile(0)) as Group[]) {
      process.env.HOME = join(deep, home);
      if (run) process.env[RUN_VARIABLE] = RUN_ID;
      else delete process.env[RUN_VARIABLE];
      let projects = projectFinder();
      for (const [directory, kind, text] of questions) {
        if (fresh) projects = projectFinder();
        const cwd = join(deep, directory);
        const decision =
          kind === "edit" ? editProblem(projects, resolve(cwd, here(text))) : shellDecision(projects, here(text), cwd);
        lines.push(await decided(decision));
      }
    }
    return shownHere(lines.join("\n"));
  },
  "shell-ari-names": async () => {
    const { ariName } = await loadSource("services/hooks/shell-places.ts");
    return inputLines((path: string) => JSON.stringify([ariName(path, true), ariName(path, false)]));
  },
  "shell-places": async () => {
    const { shellCommands } = await loadSource("services/hooks/shell-words.ts");
    const { childNames, expandNames, placeCommands, startAt } = await loadSource("services/hooks/shell-places.ts");
    const { runnerOf, simpleWords } = await loadSource("services/hooks/shell-writes.ts");
    const roots = PROJECTS.map((name) => join(deep, name));
    const shown = (entry: Placed): unknown => {
      const { closer, command, nested, place } = entry;
      const { documents, expanded, inputs, outputs, words } = command;
      const texts = [words, inputs, outputs, documents, expanded].flat().map((text) => expandNames(text, entry));
      const runner = runnerOf(command)?.name ?? null;
      const starts = runner !== null || simpleWords(command)[0] === GIT;
      const assigned = [...ASSIGNED, ...words.filter((word) => ASSIGNMENT.test(word))];
      const children = starts
        ? [true, false].map((inherits) => shownNames(childNames(entry, assigned, inherits)))
        : null;
      return [closer, nested, place, texts, children, runner === EVAL ? shownNames(entry) : null];
    };
    return shownHere(
      inputLines((text: string) =>
        JSON.stringify(placeCommands(shellCommands(here(text)), startAt(join(deep, WORK), roots)).map(shown)),
      ),
    );
  },
  "shell-steps": async () => {
    const { shellCommands } = await loadSource("services/hooks/shell-words.ts");
    const { shellSteps } = await loadSource("services/hooks/shell-writes.ts");
    const shown = ({ hiddenOutput, resolved, targets }: Step): unknown => [
      targets.map(({ kind, path }) => [kind, path]),
      resolved,
      hiddenOutput,
    ];
    return shownHere(
      inputLines((text: string) => {
        const { directory, steps } = shellSteps(shellCommands(here(text)), join(deep, WORK));
        return JSON.stringify([directory, steps.map(shown)]);
      }),
    );
  },
  "shell-transfers": async () => {
    const { gitCall } = await loadSource("services/hooks/shell-words.ts");
    const writes = await loadSource("services/hooks/shell-writes.ts");
    return inputLines((words: string[]) => {
      const [name, ...args] = writes.simpleWords({ words });
      const call = name === GIT ? gitCall(args) : null;
      const tree = call === null ? null : writes.gitTree({ words }, call);
      const parts: string[] | null = writes.sedParts(words.at(-1) ?? "");
      return JSON.stringify([
        writes.copySources(args),
        writes.transferredPaths(args),
        tree && [tree.workTree, tree.gitDirectory],
        parts?.map((part) => part.toWellFormed()),
      ]);
    });
  },
};
