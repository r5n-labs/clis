import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { ari, ariJson } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { seedAllKinds, stateFiles } from "../helpers/memory-browser";
import { CANCEL, inTerminalSteps, prompts, runWithTerminal, values } from "../helpers/terminal";

type Failure = { error: { _tag: string; message: string; hint: string } };
type Option = { flag: string };
type Described = { options: Option[]; prompts: boolean };

const POINTER = "Browse interactively with 'ari memory --browse'.";
const TERMINAL_HINT =
  "Without a terminal, read memory with 'ari memory', 'ari memory <id>', 'ari memory --search <words>', 'ari memory --notes [<task>]' or 'ari memory --snapshots [<id>]'.";
const OTHER_OPTION = "ari memory --browse takes no operand or other option";
const ROOT_VALUES = ["knowledge", "search", "tasks", "snapshots", "exit"];

const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n" }));

function failureOf(result: { exitCode: number; stdout: string; stderr: string }): Failure["error"] {
  expect(result.exitCode, result.stderr).toBe(2);
  return (JSON.parse(result.stdout) as Failure).error;
}

async function state(): Promise<Record<string, string>> {
  const gitPath = await repo.git("rev-parse", "--git-path", "ari");
  return stateFiles(repo, ".ari", gitPath);
}

describe("ari memory --browse opens only on a terminal", () => {
  test("shows Memory and ends with exit 0 on Escape or exit, changing no file", async () => {
    seedAllKinds(repo, "some-task");
    await repo.commitAll("knowledge");
    const before = await state();

    const escaped = await inTerminalSteps(
      repo,
      ["memory", "--browse"],
      [{ answer: CANCEL, kind: "select", message: "Memory" }],
    );
    expect(escaped.exitCode).toBe(0);
    expect(values(prompts(escaped, "Memory")[0])).toEqual(ROOT_VALUES);
    const exited = await inTerminalSteps(
      repo,
      ["memory", "--browse"],
      [{ answer: "exit", kind: "select", message: "Memory" }],
    );
    expect(exited.exitCode).toBe(0);
    expect(exited.stdout).toContain("Closed ari memory");

    expect(await repo.git("status", "--porcelain")).toBe("");
    expect(await state()).toEqual(before);
  });

  test("refuses to open without a terminal, with --json, or with an operand or another option, before any prompt", async () => {
    const before = await state();
    const piped = failureOf(await ari(repo, ["memory", "--browse", "--json"]));
    expect(piped.message).toBe("ari memory --browse cannot be combined with --json");

    for (const terminal of [
      { stdin: false, stdout: false },
      { stdin: true, stdout: false },
    ]) {
      const result = await runWithTerminal(repo, ["memory", "--browse"], terminal);
      expect(result.exitCode).toBe(2);
      expect(result.stderr).toContain("ari memory --browse needs a terminal");
      expect(result.stderr).toContain(TERMINAL_HINT);
    }
    const json = failureOf(
      await runWithTerminal(repo, ["memory", "--browse", "--json"], { stdin: true, stdout: true }),
    );
    expect(json).toMatchObject({ _tag: "UsageError", hint: TERMINAL_HINT });
    expect(json.message).toBe("ari memory --browse cannot be combined with --json");

    for (const extra of [
      ["some-entry"],
      ["--all"],
      ["--kind", "fact"],
      ["--task", "some-task"],
      ["--path", "src/**"],
      ["--tier", "local"],
      ["--from", join(repo.parent, "memory")],
      ["--force"],
      ["--dry-run"],
    ]) {
      const result = await runWithTerminal(repo, ["memory", "--browse", ...extra], { stdin: true, stdout: true });
      expect(result.exitCode, extra.join(" ")).toBe(2);
      expect(result.stderr).toContain(OTHER_OPTION);
      expect(result.stderr).toContain(
        "Open it with 'ari memory --browse' and filter inside it, or pass the filters to 'ari memory' without --browse.",
      );
      expect(result.stdout).not.toContain("◆");
    }
    const twoModes = failureOf(await ari(repo, ["memory", "--browse", "--notes", "--json"]));
    expect(twoModes).toMatchObject({ _tag: "UsageError", message: "--notes and --browse exclude each other" });
    expect(await state()).toEqual(before);
  });

  test("bare ari memory on a terminal lists without a prompt and points to --browse on stderr", async () => {
    seedAllKinds(repo, "some-task");

    const piped = await ari(repo, ["memory"]);
    const terminal = await inTerminalSteps(repo, ["memory"], []);
    expect(terminal.exitCode).toBe(0);
    expect(terminal.events.filter((event) => event.type === "prompt")).toEqual([]);
    expect(terminal.stdout).toBe(piped.stdout);
    expect(terminal.stderr).toBe(`${POINTER}\n`);
    expect(piped.stderr).not.toContain(POINTER);

    const json = await runWithTerminal(repo, ["memory", "--json"], { stdin: true, stdout: true });
    expect(json.stderr).not.toContain(POINTER);
    expect(json.stdout).toBe((await ari(repo, ["memory", "--json"])).stdout);
  });

  test("memory declares the new modes and filters beside the import's options and does not prompt", async () => {
    const described = await ariJson<Described>(repo, ["memory", "--help"]);
    const flags = described.options.map((option) => option.flag);

    expect(flags).toEqual(
      expect.arrayContaining(["--browse", "--notes", "--kind", "--task", "--path", "--tier", "--import", "--from"]),
    );
    expect(described.prompts).toBe(false);
  });
});
