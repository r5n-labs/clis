import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { isolatedGitEnv, runProcess } from "@r5n/cli-core/testing";
import { runSis } from "../helpers/cli";
import { createWorkspaceFixture } from "../helpers/workspace";

const USAGE_EXIT_CODE = 2;
const STONES_DIR = ".sisyphus/stones";
const FIRST = "0001-aaaaaaaa";
const SECOND = "0002-bbbbbbbb";
const PROMPTS_PATH = Bun.resolveSync("@clack/prompts", resolve(import.meta.dir, "../.."));
const CLI_FACTORY_PATH = resolve(import.meta.dir, "../../src/commands/index.ts");
const RESULT_MARKER = "STONE_TTY_RESULT:";

type Prompt = { kind: string; message: string; output: string };
type TtyOutcome = { exitCode: number; prompts: Prompt[]; output: string };

let root: string;

beforeEach(() => {
  root = createWorkspaceFixture([{ name: "@fixture/foo" }, { name: "@fixture/bar" }], "sisyphus-stone-");
  mkdirSync(join(root, STONES_DIR), { recursive: true });
  writeFileSync(join(root, ".sisyphus/config.json"), "{}\n");
});

afterEach(() => {
  rmSync(root, { force: true, recursive: true });
});

function sis(args: string[]) {
  return runSis(args, { cwd: root, env: isolatedGitEnv() });
}

function writeStone(id: string, stone: Record<string, unknown>): void {
  writeFileSync(join(root, STONES_DIR, `${id}.json`), `${JSON.stringify({ id, ...stone }, null, 2)}\n`);
}

function writeTwoStones(): void {
  writeStone(FIRST, { description: "First details", message: "fix: foo", patch: ["@fixture/foo"] });
  writeStone(SECOND, { message: "feat: bar", minor: ["@fixture/bar"] });
}

function stoneFiles(): string[] {
  return readdirSync(join(root, STONES_DIR)).sort();
}

function stoneBytes(): Record<string, string> {
  return Object.fromEntries(stoneFiles().map((file) => [file, readFileSync(join(root, STONES_DIR, file), "utf8")]));
}

function readStone(file: string): Record<string, unknown> {
  return JSON.parse(readFileSync(join(root, STONES_DIR, file), "utf8"));
}

async function runInTty(argv: string[], answers: Record<string, unknown> = {}): Promise<TtyOutcome> {
  const source = `
    import { mock } from "bun:test";
    const original = { ...await import(${JSON.stringify(PROMPTS_PATH)}) };
    const answers = ${JSON.stringify(answers)};
    const prompts = [];
    let output = "";
    const write = process.stdout.write.bind(process.stdout);
    process.stdout.write = (chunk, ...rest) => {
      output += String(chunk);
      return write(chunk, ...rest);
    };
    const record = (kind) => async ({ message, options }) => {
      prompts.push({ kind, message, output });
      const answer = answers[kind];
      if (kind === "select") {
        const values = options.map((option) => option.value);
        return typeof answer === "string" && values.includes(answer) ? answer : values[0];
      }
      if (kind === "multiselect") return options.map((option) => option.value);
      if (kind === "confirm") return answer ?? true;
      return answer ?? "fix: typed message";
    };
    mock.module(${JSON.stringify(PROMPTS_PATH)}, () => ({
      ...original,
      confirm: record("confirm"),
      multiselect: record("multiselect"),
      select: record("select"),
      text: record("text"),
    }));
    Object.defineProperty(process.stdin, "isTTY", { value: true });
    Object.defineProperty(process.stdout, "isTTY", { value: true });
    const { createSisyphusCli } = await import(${JSON.stringify(CLI_FACTORY_PATH)});
    const exitCode = await createSisyphusCli().run(${JSON.stringify(argv)});
    write(${JSON.stringify(RESULT_MARKER)} + JSON.stringify({ exitCode, prompts, output }) + "\\n");
  `;
  const { exitCode, stderr, stdout } = await runProcess([process.execPath, "--eval", source], {
    cwd: root,
    env: isolatedGitEnv(),
  });
  const line = stdout.split("\n").find((candidate) => candidate.startsWith(RESULT_MARKER));
  if (exitCode !== 0 || !line) throw new Error(`stone in a TTY failed (${exitCode}): ${stderr.trim()}`);
  return JSON.parse(line.slice(RESULT_MARKER.length)) as TtyOutcome;
}

describe("stone modes outside a terminal", () => {
  test("no ids lists the pending stones as the old list document", async () => {
    writeTwoStones();

    const result = await sis(["stone", "--json"]);

    expect(result.exitCode).toBe(0);
    const documents = JSON.parse(result.stdout) as { id: string; path: string; message: string }[];
    expect(documents.map((document) => document.id)).toEqual([FIRST, SECOND]);
    expect(documents[0]).toMatchObject({ message: "fix: foo", patch: ["@fixture/foo"] });
    expect(documents[0]?.path).toEndWith(`${STONES_DIR}/${FIRST}.json`);
  });

  test("no ids and no stones prints an empty list", async () => {
    const json = await sis(["stone", "--json"]);
    const text = await sis(["stone"]);

    expect(JSON.parse(json.stdout)).toEqual([]);
    expect(text.exitCode).toBe(0);
    expect(text.stdout).toContain("No pending stones found");
  });

  test("--verbose lists descriptions", async () => {
    writeTwoStones();

    const result = await sis(["stone", "--verbose"]);

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain("First details");
  });

  test("one id shows the stone as the old show document", async () => {
    writeTwoStones();

    const result = await sis(["stone", FIRST, "--json"]);

    expect(result.exitCode).toBe(0);
    const document = JSON.parse(result.stdout);
    expect(document).toMatchObject({ description: "First details", id: FIRST, message: "fix: foo" });
    expect(document.path).toEndWith(`${STONES_DIR}/${FIRST}.json`);
  });

  test("one id with -m edits its message", async () => {
    writeTwoStones();
    const second = readFileSync(join(root, STONES_DIR, `${SECOND}.json`), "utf8");

    const result = await sis(["stone", FIRST, "-m", "  fix: clearer  ", "--json"]);

    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.stdout)).toEqual({ id: FIRST, message: "fix: clearer" });
    expect(readStone(`${FIRST}.json`).message).toBe("fix: clearer");
    expect(readFileSync(join(root, STONES_DIR, `${SECOND}.json`), "utf8")).toBe(second);
  });

  test("--merge keeps the originals unless --delete is given", async () => {
    writeTwoStones();

    const kept = await sis(["stone", FIRST, SECOND, "--merge", "-m", "feat: combined", "--json"]);

    expect(kept.exitCode).toBe(0);
    const document = JSON.parse(kept.stdout);
    expect(document).toMatchObject({ conflicts: [], deleted: false, mergedFrom: [FIRST, SECOND] });
    expect(stoneFiles()).toHaveLength(3);
    expect(readStone(`${document.id}.json`)).toMatchObject({
      message: "feat: combined",
      minor: ["@fixture/bar"],
      patch: ["@fixture/foo"],
    });
  });

  test("--merge --delete removes the originals", async () => {
    writeTwoStones();

    const result = await sis(["stone", FIRST, SECOND, "--merge", "-m", "feat: combined", "--delete", "--json"]);

    expect(result.exitCode).toBe(0);
    const document = JSON.parse(result.stdout);
    expect(document.deleted).toBe(true);
    expect(stoneFiles()).toEqual([`${document.id}.json`]);
  });

  test("--delete removes the given stones", async () => {
    writeTwoStones();

    const result = await sis(["stone", FIRST, SECOND, "--delete", "--json"]);

    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.stdout)).toEqual({ deleted: true, ids: [FIRST, SECOND] });
    expect(stoneFiles()).toEqual([]);
  });

  test("a missing id exits 1 with StoneNotFound and changes nothing", async () => {
    writeTwoStones();
    const before = stoneBytes();

    const result = await sis(["stone", FIRST, "0003-cccccccc", "--delete", "--json"]);

    expect(result.exitCode).toBe(1);
    expect(JSON.parse(result.stdout).error).toMatchObject({ _tag: "StoneNotFound" });
    expect(stoneBytes()).toEqual(before);
  });

  test.each([
    [[FIRST, SECOND], "--merge or --delete"],
    [[FIRST, "--merge", "-m", "feat: x"], "--merge needs at least 2"],
    [[FIRST, SECOND, "--merge"], "--message"],
    [[FIRST, "-m", "   "], "--message cannot be blank"],
    [[FIRST, FIRST, "--delete"], `Stone id given twice: ${FIRST}`],
    [[FIRST, "--delete", "-m", "fix: x"], "--message"],
    [[FIRST, "--verbose"], "--verbose"],
    [["--delete"], "--delete needs stone ids outside a terminal"],
    [["--merge"], "--merge needs stone ids outside a terminal"],
    [["-m", "fix: x"], "--message needs stone ids outside a terminal"],
  ])("%j exits 2 and leaves every stone file byte-identical", async (args, message) => {
    writeTwoStones();
    const before = stoneBytes();

    const result = await sis(["stone", ...args, "--json"]);

    expect(result.exitCode).toBe(USAGE_EXIT_CODE);
    expect(JSON.parse(result.stdout).error).toMatchObject({ _tag: "UsageError" });
    expect(JSON.parse(result.stdout).error.message).toContain(message);
    expect(stoneBytes()).toEqual(before);
  });

  test("an uninitialised project fails before reading stones", async () => {
    rmSync(join(root, ".sisyphus"), { force: true, recursive: true });

    const result = await sis(["stone"]);

    expect(result.exitCode).toBe(1);
    expect(existsSync(join(root, ".sisyphus"))).toBe(false);
  });
});

describe("stone in a terminal", () => {
  test("bare stone opens the picker straight away without printing the list", async () => {
    writeTwoStones();

    const outcome = await runInTty(["stone"], { select: "show" });

    expect(outcome.exitCode).toBe(0);
    expect(outcome.prompts[0]?.kind).toBe("select");
    expect(outcome.prompts[0]?.message).toBe("Select a stone");
    expect(outcome.prompts[0]?.output).not.toContain("pending stone");
    expect(outcome.prompts[0]?.output).not.toContain(SECOND);
    expect(outcome.output).toContain(`Stone: ${FIRST}`);
  });

  test("the picker edits the chosen stone with the typed message", async () => {
    writeTwoStones();

    const outcome = await runInTty(["stone"], { select: "edit", text: "fix: picked message" });

    expect(outcome.exitCode).toBe(0);
    expect(outcome.prompts.map((prompt) => prompt.kind)).toEqual(["select", "select", "text"]);
    expect(readStone(`${FIRST}.json`).message).toBe("fix: picked message");
  });

  test("--verbose prints the list with descriptions and opens no picker", async () => {
    writeTwoStones();

    const outcome = await runInTty(["stone", "--verbose"]);

    expect(outcome.exitCode).toBe(0);
    expect(outcome.prompts).toEqual([]);
    expect(outcome.output).toContain("First details");
    expect(outcome.output).toContain(SECOND);
  });

  test("--delete without ids asks which stones to delete", async () => {
    writeTwoStones();

    const outcome = await runInTty(["stone", "--delete"]);

    expect(outcome.exitCode).toBe(0);
    expect(outcome.prompts.map(({ kind, message }) => ({ kind, message }))).toEqual([
      { kind: "multiselect", message: "Select the stones to delete" },
      { kind: "confirm", message: `Delete ${FIRST}, ${SECOND}?` },
    ]);
    expect(stoneFiles()).toEqual([]);
  });

  test("declining the delete confirmation keeps every stone", async () => {
    writeTwoStones();
    const before = stoneBytes();

    const outcome = await runInTty(["stone", "--delete"], { confirm: false });

    expect(outcome.exitCode).toBe(0);
    expect(stoneBytes()).toEqual(before);
  });

  test("merge ids without --message prompts for the message", async () => {
    writeTwoStones();

    const outcome = await runInTty(["stone", FIRST, SECOND, "--merge", "--delete"], { text: "feat: typed merge" });

    expect(outcome.exitCode).toBe(0);
    expect(outcome.prompts.map((prompt) => prompt.kind)).toEqual(["text"]);
    const [merged] = stoneFiles();
    expect(stoneFiles()).toHaveLength(1);
    expect(readStone(merged ?? "").message).toBe("feat: typed merge");
  });

  test("no picker opens when there are no stones", async () => {
    const outcome = await runInTty(["stone"]);

    expect(outcome.exitCode).toBe(0);
    expect(outcome.prompts).toEqual([]);
    expect(outcome.output).toContain("No pending stones found");
  });
});
