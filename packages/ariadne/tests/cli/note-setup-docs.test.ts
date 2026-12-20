import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseSetupCommand } from "../../src/services/install/setup";
import { NOTE_INPUT_MAX_BYTES } from "../../src/services/note-input";
import { exitFrom } from "../helpers/errors";

const PACKAGE = join(import.meta.dir, "..", "..");
const SPACES = /\s+/g;
const ASSIGNMENT_WORD = "FOO=1";
const LINE_BREAK_REFUSAL = exitFrom(() => parseSetupCommand("bun\ninstall")).message;
const ASSIGNMENT_REFUSAL = exitFrom(() => parseSetupCommand(`${ASSIGNMENT_WORD} bun install`)).message.replace(
  ASSIGNMENT_WORD,
  "<word>",
);
const UNTRACKED_MESSAGE =
  "<file> is untracked and not ignored by git, so formatters and linters that walk the repository will read it";
const UNTRUSTED_MESSAGE =
  "run.setup will start <argv as JSON> in every new run worktree, and ari runs it only once a person trusts it";
const BEHIND_LINK = "it is reached through a link into another agent's skills or out of the scope, so ari leaves it";
const DIRECTORY_KEPT = "the directory stays: it holds other files or is reached through a link";

function read(path: string): string {
  return readFileSync(join(PACKAGE, path), "utf8").replace(SPACES, " ");
}

function missing(text: string, phrases: readonly string[]): string[] {
  return phrases.filter((phrase) => !text.includes(phrase));
}

function present(text: string, phrases: readonly string[]): string[] {
  return phrases.filter((phrase) => text.includes(phrase));
}

describe("the documentation of note sources, --run-setup, untracked hooks files and skills per directory", () => {
  test("the README names the sources, their guards, --run-setup and its trust rule, the warnings and the skill rows", () => {
    expect(
      missing(read("README.md"), [
        "with its text from the arguments, a file (`--file <path>`) or standard input (`--stdin`)",
        "meets every guard that the same text given as arguments meets",
        `at most ${NOTE_INPUT_MAX_BYTES} bytes of UTF-8 text without control characters other than tabs and line breaks`,
        "`NoteFileUnreadable` or `NoteTextInvalid`",
        "split into argv without a shell and in place of the whole `run.setup` list",
        "wrap such a command in `sh -c '<command>'` or a script",
        "an install that changes `run.setup` records no trust and warns with `run-setup-untrusted`",
        "Inside an unattended run it refuses with `InsideRun`, `--dry-run` shows the row and the warning without writing, and the hint of `--check` keeps the flag",
        "An older ari rejects a configuration with `run`, so upgrade every copy first.",
        "`ari install --signing`, `ari install --run-setup`, `ari uninstall` and `ari run` refuse with `InsideRun`",
        '`--run-setup "<command>"` also writes that one command to `run.setup`',
        "(`hooks-untracked`)",
        "`hooks-untracked` and `run-setup-untrusted`, come once each, after the questions and before the plan",
        "It reports each ari 0.7 skill on a row of its own and removes a skill only where it sits",
        "a `SKILL.md` that is a link loses only the link",
        "except when `ari install --run-setup` changes `run.setup`",
        "a glob, a `~` that starts a word or a leading `NAME=value`",
        "every ari command that starts a command from the configuration, not only `ari run` but also `ari review` and an `ari check` or `ari done` whose stage runs the review gate or a command gate, refuses with `ConfigNotTrusted`",
        "`regression.setup`, `run.setup`, `run.notify` and `command` gates.",
      ]),
    ).toEqual([]);
    expect(present(read("README.md"), ["a leading `~`", "no run starts any of its commands"])).toEqual([]);
  });

  test("the reference describes every source, error, limit, refusal, warning and row", () => {
    expect(
      missing(read("docs/reference.md"), [
        "[--pack <name>] [--run-setup <command>]",
        "`ari note needs text`, hint `Pass the text as arguments, with --file <path> or with --stdin`",
        "(`--file and --stdin exclude each other`)",
        "(`--file and --stdin take the place of the note text`)",
        "the tag `NoteFileUnreadable` and `ari note cannot read <path>: <reason>`",
        "the tag `NoteTextInvalid`",
        "(`<source> holds more than 65536 bytes, more than a note takes`; standard input stops reading once past the limit)",
        "(`<source> is not UTF-8 text`)",
        "(`<source> holds the control character U+XXXX, which a note cannot hold`)",
        "(`<source> holds no note text`)",
        "The text then meets every check that argument text meets, through the same guard",
        "a `~` or `#` that starts a word (`--run-setup holds '<text>', which needs a shell`)",
        `an unquoted line break (\`${LINE_BREAK_REFUSAL}\`)`,
        `an unquoted \`NAME=value\` (\`${ASSIGNMENT_REFUSAL}\`)`,
        "(`--run-setup needs a command`)",
        "(`--run-setup has an empty argument`)",
        "in place of the whole list, keeping every other key",
        "so an install that changes `run.setup` records no trust at all",
        "`'ari install --run-setup' refuses to run inside an unattended 'ari run' (ARI_RUN is set)`",
        "with a `--run-setup` value single-quoted so that a shell hands ari the same command",
        "With `--dry-run` it reports the configuration row and the warning that a real run would, and writes nothing.",
        "`ari install` writes only `run.setup`, and only with `--run-setup`.",
        `\`${UNTRACKED_MESSAGE}\`, with the fix \`Commit <file>, or add <directory>/ to .gitignore\` (\`hooks-untracked\`)`,
        `\`${UNTRUSTED_MESSAGE}\`, with the fix \`A person reviews it with 'ari approve --config' and trusts it with 'ari approve --config --yes'\` (\`run-setup-untrusted\`)`,
        "It then shows, once each, the warnings that depend on what you chose",
        "`hooks-twice`, `hooks-untracked`, `legacy-integrations`, `run-setup-untrusted` or `target-blocked`",
        "Each ari 0.7 skill that ari removes gets its own row",
        `with the \`detail\` \`${DIRECTORY_KEPT}\``,
        `\`skipped\` with the \`reason\` \`${BEHIND_LINK}\``,
        "A `SKILL.md` that is itself a link loses only the link, never a byte of its target",
        "`ari install --signing`, `ari install --run-setup`, `ari uninstall` and `ari run` refuse with exit 1 and the tag `InsideRun`",
        "An install that changes `run.setup` (`--run-setup`) records nothing either",
      ]),
    ).toEqual([]);
  });

  test("the design gives the reasons: one guard for every source, no shell, no carried trust and skills where they sit", () => {
    expect(
      missing(read("docs/design.md"), [
        "`ari note` takes its text from exactly one source",
        "Text from a file or standard input then goes through every check that argument text goes through",
        "`services/note-input.ts` reads only a regular file, opened without blocking",
        "(`NoteFileUnreadable`)",
        "(`NoteTextInvalid`)",
        "split into argv by `services/install/setup.ts` without a shell",
        "so the install records no trust for it",
        "inside an unattended run the flag refuses with `InsideRun` before anything is read",
        "a guided install shows them once each, after its questions and before the plan: `hooks-untracked`",
        "`ari install` writes only `run.setup`, and only when `--run-setup` is given",
        "An older ari rejects a configuration with `run`, which `ari install --run-setup` writes",
        "an edit that changes `run.setup` records nothing",
        "`ari install --run-setup` and `ari run` itself refuse with `InsideRun`",
        "It removes a skill only where the skill sits, and reports each skill on a row of its own",
        "uninstall surveys every skill",
        "`run.setup` and `run.notify` start commands, so they are part of the trust digest",
      ]),
    ).toEqual([]);
    expect(present(read("docs/design.md"), ["It only tunes `ari run`, so it is outside"])).toEqual([]);
  });

  test("the package guide names the modules and their rules", () => {
    expect(
      missing(read("AGENTS.md"), [
        "`note-input.ts` (the readers of `ari note --file` and `--stdin`",
        "`NoteFileUnreadable` and `NoteTextInvalid`",
        "meets every guard of it, never a privacy or local-copy guard of its own",
        "`setup.ts`, the splitter of `--run-setup`",
        "refuses with `InsideRun` while `ARI_RUN` is set and never carries trust",
        "the planner warns `hooks-untracked`",
        "the guided install shows `hooks-untracked` and `run-setup-untrusted` after its questions and before the plan",
        "a skill is removed only where it sits",
        "`removeManagedLink`",
        "with the kept-directory detail, from a survey of every skill taken before any target runs",
      ]),
    ).toEqual([]);
    expect(present(read("AGENTS.md"), ["never a check of its own"])).toEqual([]);
  });
});
