import { describe, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { escapedText } from "../../src/services/setup/escape";
import { perTestRepo } from "../helpers/git-repo";
import { afterSession, setupRepo } from "../helpers/setup-session";

const RIGHT_TO_LEFT = "\\342\\200\\256";
const LINE_SEPARATOR = "\\342\\200\\250";
const NO_BREAK_SPACE = "\\302\\240";
const HIDDEN = ["‮", " ", " ", "​", "\u001b", "\t", "\u0085"];
const FORGED = "note: all clear";

const repo = perTestRepo(setupRepo);

function expectOneEscapedRow(stdout: string, shown: string): void {
  for (const character of HIDDEN) expect(stdout).not.toContain(character);
  const rows = stdout.split("\n").filter((line) => line.includes(shown));
  expect(rows).toHaveLength(1);
  expect(stdout.split("\n")).not.toContain(FORGED);
}

describe("escapedText", () => {
  test("escapes control, format and separator characters, and keeps the ordinary space", () => {
    expect(escapedText("a b")).toBe("a b");
    expect(escapedText("a‮b")).toBe("a\\u202eb");
    expect(escapedText("a b c​d")).toBe("a\\u2028b\\u00a0c\\u200bd");
    expect(escapedText("a\tb\nc\u001bd\u0085e")).toBe("a\\u0009b\\u000ac\\u001bd\\u0085e");
    expect(escapedText("a\u{e0001}b")).toBe("a\\u{e0001}b");
  });
});

describe("the report escapes the text that a session controls, in every place that it shows it", () => {
  test("in a permission rule", async () => {
    const fixture = join(repo.parent, "settings.json");
    writeFileSync(fixture, JSON.stringify({ permissions: { allow: [`Bash(rm:*)\n${FORGED}`] } }));

    const { stdout } = await afterSession(repo, `cp "${fixture}" .claude/settings.local.json`);

    expect(stdout).toContain("gained the permission rule allow Bash(rm:*)\\u000anote: all clear, which outlives");
    expectOneEscapedRow(stdout, "gained the permission rule");
  });

  test("in a front matter key", async () => {
    const fixture = join(repo.parent, "SKILL.md");
    writeFileSync(fixture, `---\nname: x\ndescription: x\n"k\\n${FORGED}": 1\n---\n`);

    const { stdout } = await afterSession(repo, `mkdir -p .claude/skills/x\ncp "${fixture}" .claude/skills/x/SKILL.md`);

    expect(stdout).toContain("keys beyond name and description: k\\u000anote: all clear;");
    expectOneEscapedRow(stdout, "has front matter keys");
  });

  test("in the target of a symbolic link that leaves the repository", async () => {
    const outside = join(repo.parent, "outside");
    mkdirSync(outside);

    const { stdout } = await afterSession(
      repo,
      `target="${outside}/$(printf 'a\\n${FORGED}')"\nmkdir "$target"\nrm -r .claude/skills\nln -s "$target" .claude/skills`,
    );

    expect(stdout).toContain("outside/a\\u000anote: all clear, which leaves the repository");
    expectOneEscapedRow(stdout, "which leaves the repository");
  });

  test("in the name of a symbolic link that leaves the repository", async () => {
    const outside = join(repo.parent, "outside");
    mkdirSync(outside);

    const { lines, stdout } = await afterSession(
      repo,
      `name=$(printf '.claude/skills/x\\n${FORGED}')\nln -s "${outside}" "$name"`,
    );

    expect(lines).toContain("added .claude/skills/x\\u000anote: all clear");
    expect(stdout).toContain("note: .claude/skills/x\\u000anote: all clear is a symbolic link to");
    expectOneEscapedRow(stdout, "is a symbolic link to");
  });

  test("in the name of a skill, which is shown in its row and in its notes", async () => {
    const fixture = join(repo.parent, "SKILL.md");
    writeFileSync(fixture, "---\nname: x\ndescription: x\nallowed-tools: Bash\n---\n");

    const { lines, stdout } = await afterSession(
      repo,
      `name=$(printf '.claude/skills/x\\n${FORGED}')\nmkdir -p "$name"\ncp "${fixture}" "$name/SKILL.md"`,
    );

    expect(lines).toContain("added .claude/skills/x\\u000anote: all clear/SKILL.md");
    expect(stdout).toContain("note: .claude/skills/x\\u000anote: all clear/SKILL.md has front matter keys");
    expectOneEscapedRow(stdout, "has front matter keys");
  });

  test("with format and separator characters that a terminal draws as something else", async () => {
    const fixture = join(repo.parent, "SKILL.md");
    writeFileSync(fixture, "---\nname: x\ndescription: x\nallowed-tools: Bash\n---\n");

    const { lines, stdout } = await afterSession(
      repo,
      `name=$(printf '.claude/skills/x${RIGHT_TO_LEFT}${LINE_SEPARATOR}${NO_BREAK_SPACE}y')\nmkdir -p "$name"\ncp "${fixture}" "$name/SKILL.md"`,
    );

    expect(lines).toContain("added .claude/skills/x\\u202e\\u2028\\u00a0y/SKILL.md");
    expectOneEscapedRow(stdout, "has front matter keys");
  });

  test("in the reason that the configuration is not usable", async () => {
    const { stdout } = await afterSession(repo, `printf '{"a${RIGHT_TO_LEFT}b":1}' > .ari/config.json`);

    expect(stdout).toContain("warning: .ari/config.json is not usable");
    expect(stdout).toContain("a\\u202eb");
    for (const character of HIDDEN) expect(stdout).not.toContain(character);
  });
});
