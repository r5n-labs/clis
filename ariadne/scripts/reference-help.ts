import { mock } from "bun:test";
import * as os from "node:os";
import { join } from "node:path";
import { requireOwnHome } from "./own-home";
import { browsed, type Scripted, takeQuestions } from "./reference-browser";
import { unframed } from "./reference-cli";
import { checkout, inputFile, loadSource, plain, type Query } from "./reference-kit";
import { told } from "./reference-memory-commands";
import { variable } from "./reference-setup";

type Suggestion = { command: string; reason: string };
type Named = { name: string; run?: unknown; subcommands: Named[] };
type Pages = { commands: string[]; description: string; lines: string[][]; suggestions: Suggestion[] };
type Place = { cwd: string; home: string; vars: Record<string, string> };
type Menus = { commands: string[]; scripts: Scripted[][] };

const cliCore = () => import(join(checkout, "packages/core/index.ts"));

async function commandsNamed(names: readonly string[]): Promise<Named[]> {
  const { memoryCommands } = await loadSource("commands/memory/index.ts");
  const known: Named[] = [...Object.values(await loadSource("commands/index.ts")), ...Object.values(memoryCommands)];
  return names.map((name) => {
    const found = known.find((command) => command.name === name);
    if (found === undefined) throw new Error(`TypeScript has no command ${name}`);
    return found;
  });
}

const tellingName = (command: Named, path = command.name): Named => ({
  ...command,
  run: command.run && (() => process.stdout.write(`runs ${path}\n`)),
  subcommands: command.subcommands.map((below) => tellingName(below, `${path} ${below.name}`)),
});

const isQuestion = (line: unknown): boolean => typeof line === "object" && line !== null && "kind" in line;

/** What ari writes to stderr for a line about a failure, which the scripted person sees among the questions. */
function failureLine(line: unknown): string | null {
  const said = typeof line === "object" && line !== null && "say" in line ? String(line.say) : "";
  if (said.startsWith("hint: ")) return `${said}\n`;
  return said.startsWith("warning: ") ? `${said.replace("warning", "error")}\n` : null;
}

export const helpQueries: Record<string, Query> = {
  "cli-menus": async () => {
    await takeQuestions();
    const { defineCli } = await cliCore();
    const { commands, scripts } = JSON.parse(inputFile(0)) as Menus;
    const named = await commandsNamed(commands);
    const cli = defineCli({
      bin: "ari",
      commands: named,
      interactive: { clearOnStart: false },
      name: "x",
      version: "0",
    });
    const lines: string[] = [];
    for (const script of scripts) {
      const { ran, seen } = await browsed(process.cwd(), script, () => told(() => cli.run(["--interactive"])));
      const between = seen.slice(seen.findIndex(isQuestion), seen.findLastIndex(isQuestion) + 1);
      const failures = between.flatMap((line) => failureLine(line) ?? []);
      const asked = between.filter((line) => failureLine(line) === null);
      const err = `${failures.join("")}${unframed(Bun.stripANSI(ran.err))}`;
      lines.push(JSON.stringify({ code: ran.code, err, out: ran.out, seen: asked }));
    }
    return plain(lines.join("\n"));
  },
  "cli-pages": async () => {
    variable("FORCE_COLOR", "1");
    variable("NO_COLOR", null);
    const { commands, description, lines, suggestions } = JSON.parse(inputFile(0)) as Pages;
    const { defineCli } = await cliCore();
    const { RETIRED_COMMANDS } = await loadSource("retired.ts");
    const cli = defineCli({
      bin: "ari",
      commands: (await commandsNamed(commands)).map((command) => tellingName(command)),
      description,
      name: "Ariadne",
      retired: RETIRED_COMMANDS,
      suggest: () => suggestions,
      version: "0",
    });
    const pages: string[] = [];
    for (const words of lines) {
      const { code, err, out } = await told(() => cli.run(words));
      pages.push(`$ ari ${JSON.stringify(words)}\nexit ${code} ${out}${unframed(Bun.stripANSI(err))}`);
    }
    return pages.join("\n");
  },
  suggestions: async () => {
    mock.module("node:os", () => ({ ...os, default: os, homedir: () => process.env.HOME ?? "" }));
    const { suggestions } = await loadSource("services/suggest.ts");
    const { collectSuggestions } = await import(join(checkout, "packages/core/src/cli/suggest.ts"));
    const cli = { suggest: ({ cwd }: { cwd: string }) => suggestions(cwd) };
    const { version } = await loadSource("../package.json");
    const root = process.cwd();
    const environment = process.env;
    const lines: string[] = [];
    for (const { cwd, home, vars } of JSON.parse(inputFile(0)) as Place[]) {
      requireOwnHome(root, { ...vars, HOME: join(root, home) });
      process.env = { ...vars, HOME: join(root, home) };
      process.chdir(join(root, cwd));
      const found: Suggestion[] = await collectSuggestions(cli);
      lines.push(JSON.stringify(found.map(({ command, reason }) => [command, reason])));
    }
    process.env = environment;
    process.chdir(root);
    return plain(lines.join("\n")).replaceAll(`this is ${version}`, "this is <version>");
  },
};
