import { describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { NOTE_INPUT_MAX_BYTES } from "../../src/services/note-input";
import { type AriResult, ari, ariJson, CLI_ENTRY, cliEnv, startedTask } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { configure } from "../memory/helpers";

type Entry = { id: string; kind: string; scope: string[]; text: string };
type Note = { target: string; entry: Entry; text?: string };
type Failure = { error: { _tag: string; message: string; hint: string; exitCode: number; causes: unknown[] } };
type Help = { commands: { path: string; options: { flag: string }[]; commands: Help["commands"] }[] };
type RecordNote = { text: string; by?: string };

const SOURCES_HINT = "Pass the text as arguments, with --file <path> or with --stdin";
const NOT_REGULAR = "it is not a regular file";
const UNREADABLE = "NoteFileUnreadable";
const INVALID = "NoteTextInvalid";
const STDIN = "standard input";
const RUN_ID = "20261219T120000000Z";
const NO_ACCESS = 0o000;
const READABLE = 0o644;
const PRIVATE = "The staging database answers on db7.corp.internal port 6432";
const part = (...pieces: string[]): string => pieces.join("");
const GITHUB_TOKEN = part("gh", "p_", "A".repeat(36));
const PHONE = "Call the on-call phone +44 20 7946 0958 first";
const TASK = {
  checks: { works: { run: "true" } },
  criteria: [{ checks: ["works"], id: "AC-1", text: "Works" }],
  scope: ["src/**"],
  title: "Do the work",
};
const TARGETS: readonly (readonly string[])[] = [[], ["--global"], ["--local"]];

const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n", "src/app.txt": "v1\n" }));

function listing(directory: string): Record<string, string> {
  if (!existsSync(directory)) return {};
  const files: Record<string, string> = {};
  const walk = (path: string): void => {
    for (const name of readdirSync(path).sort()) {
      const child = join(path, name);
      if (statSync(child).isDirectory()) walk(child);
      else files[relative(directory, child)] = readFileSync(child, "utf8");
    }
  };
  walk(directory);
  return files;
}

async function world(): Promise<string> {
  return JSON.stringify({
    knowledge: listing(join(repo.root, ".ari/knowledge")),
    local: listing(join(repo.root, ".git/ari/local")),
    status: await repo.git("status", "--porcelain", "--untracked-files=all"),
    tasks: listing(join(repo.root, ".ari/tasks")),
  });
}

async function note(args: readonly string[], stdin?: string, env: Record<string, string> = {}): Promise<AriResult> {
  return ari(repo, ["note", ...args, "--json"], { env, stdin });
}

async function refused(
  args: readonly string[],
  exitCode: number,
  tag: string,
  stdin?: string,
): Promise<Failure["error"]> {
  const before = await world();
  const result = await note(args, stdin);
  expect(result.exitCode, `${args.join(" ")}: ${result.stderr}`).toBe(exitCode);
  const { error } = JSON.parse(result.stdout) as Failure;
  expect(error._tag).toBe(tag);
  expect(await world()).toBe(before);
  return error;
}

async function written(args: readonly string[], stdin?: string): Promise<Note> {
  const result = await note(args, stdin);
  expect(result.exitCode, result.stderr).toBe(0);
  return JSON.parse(result.stdout) as Note;
}

function writeBytes(path: string, bytes: string | Uint8Array): void {
  mkdirSync(join(repo.root, "notes"), { recursive: true });
  writeFileSync(join(repo.root, path), bytes);
}

function taskNotes(id: string): RecordNote[] {
  return (JSON.parse(repo.read(`.ari/tasks/${id}.json`)) as { notes: RecordNote[] }).notes;
}

function knowledgeTexts(): string[] {
  return Object.values(listing(join(repo.root, ".ari/knowledge")));
}

describe("ari note takes its text from exactly one source", () => {
  test("declares --file and --stdin in its help", async () => {
    const help = JSON.parse((await ari(repo, ["--help", "--json"])).stdout) as Help;
    const command = help.commands.find((candidate) => candidate.path === "ari note");

    expect(command?.options.map((option) => option.flag)).toEqual(expect.arrayContaining(["--file", "--stdin"]));
  });

  test("no text at all is a usage error that names the three sources, for a task note, --global and --local", async () => {
    await startedTask(repo, TASK);
    for (const target of [...TARGETS, ["--global", "--kind", "gotcha"]]) {
      const error = await refused(target, 2, "UsageError");
      expect(error).toMatchObject({ hint: SOURCES_HINT, message: "ari note needs text" });
    }
  });

  test("--file with --stdin, and words with either, are usage errors that read and write nothing", async () => {
    await startedTask(repo, TASK);
    writeBytes("notes/finding.md", "From the file.\n");
    await repo.commitAll("notes");
    for (const target of TARGETS) {
      const both = await refused([...target, "--file", "notes/finding.md", "--stdin"], 2, "UsageError", "stdin\n");
      expect(both.message).toBe("--file and --stdin exclude each other");
      for (const source of [["--file", "notes/missing.md"], ["--stdin"]]) {
        const words = await refused([...target, ...source, "Positional", "words"], 2, "UsageError", "stdin\n");
        expect(words.message).toBe("--file and --stdin take the place of the note text");
      }
    }
  });

  test("a usage error of the flags comes before the file is opened", async () => {
    const error = await refused(["--global", "--local", "--file", "notes/missing.md"], 2, "UsageError");

    expect(error.message).toBe("--global and --local exclude each other");
  });
});

describe("--file reads only a regular file", () => {
  test("a missing path, a directory, a FIFO, a device and an unreadable file fail with NoteFileUnreadable", async () => {
    writeBytes("notes/sealed.md", "Sealed.\n");
    chmodSync(join(repo.root, "notes/sealed.md"), NO_ACCESS);
    expect(Bun.spawnSync(["mkfifo", join(repo.root, "notes", "pipe")]).exitCode).toBe(0);

    try {
      const missing = await refused(["--local", "--file", "notes/missing.md"], 1, UNREADABLE);
      const directory = await refused(["--file", "notes"], 1, UNREADABLE);
      const pipe = await refused(["--global", "--file", "notes/pipe"], 1, UNREADABLE);
      const device = await refused(["--local", "--file", "/dev/null"], 1, UNREADABLE);
      const sealed = await refused(["--local", "--file", "notes/sealed.md"], 1, UNREADABLE);

      expect(missing.message.startsWith("ari note cannot read notes/missing.md: ")).toBe(true);
      expect(missing.causes.length).toBeGreaterThan(0);
      expect(directory.message).toBe(`ari note cannot read notes: ${NOT_REGULAR}`);
      expect(pipe.message).toBe(`ari note cannot read notes/pipe: ${NOT_REGULAR}`);
      expect(device.message).toBe(`ari note cannot read /dev/null: ${NOT_REGULAR}`);
      expect(sealed.message.startsWith("ari note cannot read notes/sealed.md: ")).toBe(true);
      expect(sealed.causes.length).toBeGreaterThan(0);
    } finally {
      chmodSync(join(repo.root, "notes/sealed.md"), READABLE);
    }
  });
});

describe("text from a file or standard input is bounded text", () => {
  test("more than 65536 bytes is refused from a file and from standard input, and exactly 65536 is taken", async () => {
    const id = await startedTask(repo, TASK);
    expect(NOTE_INPUT_MAX_BYTES).toBe(65_536);
    writeBytes("notes/big.md", "a".repeat(NOTE_INPUT_MAX_BYTES + 1));
    writeBytes("notes/full.md", "a".repeat(NOTE_INPUT_MAX_BYTES));

    const big = await refused(["--file", "notes/big.md"], 1, INVALID);
    const stdin = await refused(["--stdin"], 1, INVALID, "a".repeat(NOTE_INPUT_MAX_BYTES + 1));

    expect(big.message).toBe("notes/big.md holds more than 65536 bytes, more than a note takes");
    expect(stdin.message).toBe(`${STDIN} holds more than 65536 bytes, more than a note takes`);
    expect((await written(["--file", "notes/full.md"])).text).toHaveLength(NOTE_INPUT_MAX_BYTES);
    expect(taskNotes(id)).toHaveLength(1);
  });

  test("standard input stops reading once past the limit, so an endless stream ends in the refusal", async () => {
    const producer = Bun.spawn(["yes", "endless note text"], { stderr: "ignore", stdout: "pipe" });
    const child = Bun.spawn([process.execPath, CLI_ENTRY, "note", "--local", "--stdin", "--json"], {
      cwd: repo.root,
      env: cliEnv(repo),
      stderr: "pipe",
      stdin: producer.stdout,
      stdout: "pipe",
    });
    const [stdout, exitCode] = await Promise.all([new Response(child.stdout).text(), child.exited]);
    producer.kill();

    expect(exitCode).toBe(1);
    expect((JSON.parse(stdout) as Failure).error).toMatchObject({
      _tag: INVALID,
      message: `${STDIN} holds more than 65536 bytes, more than a note takes`,
    });
  });

  test("bytes that are not UTF-8 and control characters other than a tab or a line feed are refused", async () => {
    writeBytes("notes/latin1.md", Uint8Array.from([0x41, 0xff, 0xfe, 0x42]));
    writeBytes("notes/nul.md", "Visible rule.\u0000\nHidden paragraph.\n");
    writeBytes("notes/cr.md", "one\rtwo\n");
    writeBytes("notes/del.md", "rubout\u007f\n");
    writeBytes("notes/c1.md", "next\u0085line\n");

    const latin1 = await refused(["--global", "--file", "notes/latin1.md"], 1, INVALID);
    const nul = await refused(["--global", "--file", "notes/nul.md"], 1, INVALID);
    const lone = await refused(["--local", "--file", "notes/cr.md"], 1, INVALID);
    const del = await refused(["--local", "--file", "notes/del.md"], 1, INVALID);
    const c1 = await refused(["--local", "--file", "notes/c1.md"], 1, INVALID);
    const terminal = await refused(["--local", "--stdin"], 1, INVALID, "clear \u001b[2J screen");

    expect(latin1.message).toBe("notes/latin1.md is not UTF-8 text");
    expect(nul.message).toBe("notes/nul.md holds the control character U+0000, which a note cannot hold");
    expect(lone.message).toBe("notes/cr.md holds the control character U+000D, which a note cannot hold");
    expect(del.message).toBe("notes/del.md holds the control character U+007F, which a note cannot hold");
    expect(c1.message).toBe("notes/c1.md holds the control character U+0085, which a note cannot hold");
    expect(terminal.message).toBe(`${STDIN} holds the control character U+001B, which a note cannot hold`);
  });

  test("standard input that is not UTF-8 is refused with its source", async () => {
    const child = Bun.spawn([process.execPath, CLI_ENTRY, "note", "--local", "--stdin", "--json"], {
      cwd: repo.root,
      env: cliEnv(repo),
      stderr: "pipe",
      stdin: Uint8Array.from([0x41, 0xc3, 0x28]),
      stdout: "pipe",
    });
    const [stdout, exitCode] = await Promise.all([new Response(child.stdout).text(), child.exited]);

    expect(exitCode).toBe(1);
    expect((JSON.parse(stdout) as Failure).error).toMatchObject({
      _tag: INVALID,
      message: `${STDIN} is not UTF-8 text`,
    });
  });

  test("empty or blank text is refused, and CR LF line ends count as line breaks", async () => {
    writeBytes("notes/blank.md", "  \n\t\n");
    writeBytes("notes/crlf-only.md", "\r\n\r\n");
    writeBytes("notes/empty.md", "");

    const blank = await refused(["--global", "--file", "notes/blank.md"], 1, INVALID);
    const crlf = await refused(["--local", "--file", "notes/crlf-only.md"], 1, INVALID);
    const empty = await refused(["--local", "--file", "notes/empty.md"], 1, INVALID);
    const stdin = await refused(["--local", "--stdin"], 1, INVALID, "");

    expect(blank.message).toBe("notes/blank.md holds no note text");
    expect(crlf.message).toBe("notes/crlf-only.md holds no note text");
    expect(empty.message).toBe("notes/empty.md holds no note text");
    expect(stdin.message).toBe(`${STDIN} holds no note text`);
  });

  test("accepted text keeps its line breaks, CR LF becomes LF and a final line break stores the argument's text", async () => {
    const id = await startedTask(repo, TASK);
    writeBytes("notes/crlf.md", "line one\r\nline two\r\n");
    writeBytes("notes/tabbed.md", "first\tcolumn\nsecond line\n");
    writeBytes("notes/plain.md", "The fixture needs a real git repository.\n");

    await written(["The fixture needs a real git repository."]);
    await written(["--file", "notes/plain.md"]);
    await written(["--stdin"], "The fixture needs a real git repository.\n");
    await written(["--file", "notes/crlf.md"]);
    const local = await written(["--local", "--file", "notes/tabbed.md"]);
    const fromWords = await written(["--global", "--kind", "gotcha", "Profile resolution stays synchronous."]);
    const fromStdin = await written(["--global", "--kind", "gotcha", "--stdin"], "Keep the second rule.\r\n");

    expect(taskNotes(id).map((item) => item.text)).toEqual([
      "The fixture needs a real git repository.",
      "The fixture needs a real git repository.",
      "The fixture needs a real git repository.",
      "line one\nline two",
    ]);
    expect(local.entry.text).toBe("first\tcolumn\nsecond line");
    expect(fromWords.entry.text).toBe("Profile resolution stays synchronous.");
    expect(fromStdin.entry).toMatchObject({ kind: "gotcha", text: "Keep the second rule." });
  });
});

describe("text from a file or standard input meets every guard of argument text", () => {
  test("a task note and --global that repeat a local entry are refused as the same words are", async () => {
    await startedTask(repo, TASK);
    const local = (await ariJson<Note>(repo, ["note", "--local", PRIVATE])).entry.id;
    writeBytes("notes/copy.md", `context: ${PRIVATE}\n`);
    writeBytes("notes/global.md", `Remember: ${PRIVATE}\n`);
    writeBytes("notes/scoped.md", "Notes about the hosts.\n");
    await repo.commitAll("notes");

    const words = await refused([`context: ${PRIVATE}`], 1, "LocalCopyRefused");
    const file = await refused(["--file", "notes/copy.md"], 1, "LocalCopyRefused");
    const stdin = await refused(["--stdin"], 1, "LocalCopyRefused", `context: ${PRIVATE}\n`);
    expect(words.message).toBe(`The note repeats the local entry ${local}; local entries stay in this clone`);
    expect(file).toEqual(words);
    expect(stdin).toEqual(words);

    const globalWords = await refused(["--global", `Remember: ${PRIVATE}`], 1, "LocalCopyRefused");
    const globalFile = await refused(["--global", "--file", "notes/global.md"], 1, "LocalCopyRefused");
    const globalStdin = await refused(["--global", "--stdin"], 1, "LocalCopyRefused", `Remember: ${PRIVATE}\n`);
    expect(globalWords.message).toBe(`The entry repeats the local entry ${local}; local entries stay in this clone`);
    expect(globalFile).toEqual(globalWords);
    expect(globalStdin).toEqual(globalWords);

    const scope = ["--global", "--scope", "hosts/db7.corp.internal/**"];
    const scopeWords = await refused([...scope, "Notes about the hosts."], 1, "LocalCopyRefused");
    expect(await refused([...scope, "--file", "notes/scoped.md"], 1, "LocalCopyRefused")).toEqual(scopeWords);
    expect(knowledgeTexts()).toEqual([]);
  });

  test("a task note and --global that hold a secret or personal data are refused as the same words are", async () => {
    const id = await startedTask(repo, TASK);
    writeBytes("notes/phone.md", `${PHONE}\n`);
    writeBytes("notes/token.md", `CI uses token=${GITHUB_TOKEN}\n`);
    await repo.commitAll("notes");

    const phone = await refused([PHONE], 1, "PrivateDataRefused");
    expect(phone.message).toBe("The note holds a phone number (line 1); it would be committed");
    expect(await refused(["--file", "notes/phone.md"], 1, "PrivateDataRefused")).toEqual(phone);
    expect(await refused(["--stdin"], 1, "PrivateDataRefused", `${PHONE}\n`)).toEqual(phone);

    const token = await refused(["--global", `CI uses token=${GITHUB_TOKEN}`], 1, "PrivateDataRefused");
    expect(token.message).toBe("The entry holds a token or secret (line 1); it would be committed");
    expect(await refused(["--global", "--file", "notes/token.md"], 1, "PrivateDataRefused")).toEqual(token);
    const stdinToken = await refused(
      ["--global", "--stdin"],
      1,
      "PrivateDataRefused",
      `CI uses token=${GITHUB_TOKEN}\n`,
    );
    expect(stdinToken).toEqual(token);

    const secondLine = await refused(["--stdin"], 1, "PrivateDataRefused", `Deploy notes.\n${PHONE}\n`);
    expect(secondLine.message).toBe("The note holds a phone number (line 2); it would be committed");
    expect(taskNotes(id)).toEqual([]);
    expect(knowledgeTexts()).toEqual([]);
  });

  test("--local takes private text from a file and from standard input", async () => {
    writeBytes("notes/private.md", `${PRIVATE}\n`);

    const file = await written(["--local", "--file", "notes/private.md"]);
    const stdin = await written(["--local", "--kind", "constraint", "--stdin"], `Use ${PRIVATE}\n`);

    expect(file.target).toBe("local");
    expect(file.entry.text).toBe(PRIVATE);
    expect(stdin.entry).toMatchObject({ kind: "constraint", text: `Use ${PRIVATE}` });
    expect(knowledgeTexts()).toEqual([]);
  });

  test("the knowledge budget and the entry size limit hold for text from a file", async () => {
    configure(repo, { maxBytes: 2000, maxEntryBytes: 1000 });
    const rule = (index: number): string =>
      `Constraint ${index}: ${"Keep this rule in every package. ".repeat(27).trim()}`;
    expect((await note(["--global", "--kind", "constraint", rule(0)])).exitCode).toBe(0);
    expect((await note(["--global", "--kind", "constraint", rule(1)])).exitCode).toBe(0);
    writeBytes("notes/third.md", `${rule(2)}\n`);
    writeBytes("notes/long.md", `${"x".repeat(1001)}\n`);

    const words = await refused(["--global", "--kind", "constraint", rule(2)], 1, "KnowledgeOverBudget");
    const file = await refused(
      ["--global", "--kind", "constraint", "--file", "notes/third.md"],
      1,
      "KnowledgeOverBudget",
    );
    expect(file).toEqual(words);

    const longWords = await note(["--global", "x".repeat(1001)]);
    const longFile = await note(["--global", "--file", "notes/long.md"]);
    expect(longWords.exitCode).toBe(1);
    expect(longFile.exitCode).toBe(1);
    expect(JSON.parse(longFile.stdout)).toEqual(JSON.parse(longWords.stdout));
  });

  test("a task note from a file or standard input written while ARI_RUN is set records that the run wrote it", async () => {
    const id = await startedTask(repo, TASK);
    writeBytes("notes/run.md", "Written by the run from a file.\n");
    const run = { ARI_RUN: RUN_ID };

    expect((await note(["--file", "notes/run.md"], undefined, run)).exitCode).toBe(0);
    expect((await note(["--stdin"], "Written by the run from stdin.\n", run)).exitCode).toBe(0);

    expect(taskNotes(id)).toEqual([
      expect.objectContaining({ by: "run", text: "Written by the run from a file." }),
      expect.objectContaining({ by: "run", text: "Written by the run from stdin." }),
    ]);
  });
});
