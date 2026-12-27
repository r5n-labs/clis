import { readFileSync } from "node:fs";
import { join } from "node:path";
import { checkout, inputLines, loadSource, type Query, sourceRoot } from "./reference-kit";
import { testedLines } from "./tested-lines";

type Command = { documents: string[]; words: string[] };
type File = { placed: unknown; text: string };
type Named = { directories: string[]; names: Record<string, string>; text: string; unknown: boolean };

const TEMPORARY = "/ari-temporary";
const BRACES = "services/hooks/shell-braces.ts";
const SHELL_SOURCES = ["shell-flow", "shell-words", "shell-writes"];
const SOURCE_TEXT = /"([^"\n]+)"/g;

const words = () => loadSource("services/hooks/shell-words.ts");
const writes = () => loadSource("services/hooks/shell-writes.ts");
const places = () => loadSource("services/hooks/shell-places.ts");
const flow = () => loadSource("services/hooks/shell-flow.ts");

function sourceWords(): string[] {
  const files = SHELL_SOURCES.map((name) => readFileSync(join(sourceRoot, "services/hooks", `${name}.ts`), "utf8"));
  const texts = files.flatMap((file) => [...file.matchAll(SOURCE_TEXT)].map(([, text = ""]) => text));
  return [...new Set(texts.flatMap((text) => text.split(" ")).filter((word) => word !== ""))].sort();
}

export const shellQueries: Record<string, Query> = {
  "shell-braces": async () => {
    if (!readFileSync(join(sourceRoot, BRACES), "utf8").includes("Number.isSafeInteger")) {
      throw new Error(`${checkout} counts some sequences for ever; take a checkout with the corrected ${BRACES}`);
    }
    const { braceWords } = await loadSource(BRACES);
    return inputLines((word: string) => JSON.stringify(braceWords(word)));
  },
  "shell-commands": async () => {
    const { shellCommands } = await words();
    return inputLines((text: string) => JSON.stringify(shellCommands(text)));
  },
  "shell-every": async () => {
    const { everyCommand } = await words();
    return inputLines((text: string) =>
      JSON.stringify(everyCommand(text).map((command: Command) => [command.words, command.documents])),
    );
  },
  "shell-flows": async () => {
    process.env.TMPDIR = TEMPORARY;
    const { shellCommands } = await words();
    const { placeCommands, startAt } = await places();
    const { feedsLater, fedRunner, flowOf, isQuiet } = await flow();
    return inputLines(({ directory, text }: { directory: string; text: string }) => {
      const placed: unknown[] = placeCommands(shellCommands(text), startAt(directory, [directory]));
      const flows = placed.map((_, index) => {
        const { onward, outputs } = flowOf(placed, index);
        const files = outputs.map((file: File) => [file.text, placed.indexOf(file.placed)]);
        return [onward, files, feedsLater(placed, index, outputs), isQuiet(placed, index)];
      });
      return JSON.stringify([flows, fedRunner(placed)]);
    });
  },
  "shell-names": async () => {
    const { expandNames, plainNames, readings } = await places();
    return inputLines(({ directories, names, text, unknown }: Named) => {
      const place = { directories, unknown };
      const expanded = expandNames(text, { names: new Map(Object.entries(names)), place });
      return JSON.stringify([expanded, plainNames(text), readings(text, place)]);
    });
  },
  "shell-lines": () =>
    testedLines(checkout)
      .map((line) => JSON.stringify(line))
      .join("\n"),
  "shell-known": () =>
    sourceWords()
      .map((word) => JSON.stringify(word))
      .join("\n"),
  "shell-parts": async () => {
    const { tokensOf } = await flow();
    return inputLines((text: string) => JSON.stringify([tokensOf(text, true), tokensOf(text, false)]));
  },
  "shell-programs": async () => {
    const { baseName, gitCall } = await words();
    const { commandWords, isReader, runnerOf, sedScripts, simpleWords } = await writes();
    const { runnerScript } = await flow();
    return inputLines((given: string[]) => {
      const command = { words: given };
      const runner = runnerOf(command);
      const script = runner === null ? null : (runnerScript(runner) ?? null);
      const [name = "", ...args] = simpleWords(command);
      const own = [commandWords(command), name, baseName(given[0] ?? ""), isReader(command), runner, script];
      return JSON.stringify([...own, gitCall(args), sedScripts(args)]);
    });
  },
};
