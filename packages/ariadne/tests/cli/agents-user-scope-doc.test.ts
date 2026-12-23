import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const DOCUMENT = readFileSync(join(import.meta.dir, "..", "..", "docs", "agents-user-scope.md"), "utf8");
const AGENT_SECTIONS = ["Claude Code", "Codex CLI", "Gemini CLI", "Cursor", "GitHub Copilot CLI"];
const FIELDS = [
  "User hook file:",
  "Command execution:",
  "Session start:",
  "Exit and timeout:",
  "Project hooks load:",
  "User instruction file:",
  "User skills:",
  "Sources:",
];
const USER_COMMAND =
  "command -v ari >/dev/null 2>&1 || exit 0; ARI_HOOK_SCOPE=user exec ari hook <agent> session-start";
const UNVERIFIED = "**unverified**";

function section(heading: string): string {
  const start = DOCUMENT.indexOf(`\n## ${heading}\n`);
  if (start === -1) throw new Error(`docs/agents-user-scope.md has no section ${heading}`);
  const rest = DOCUMENT.slice(start + heading.length + 5);
  const end = rest.indexOf("\n## ");
  return end === -1 ? rest : rest.slice(0, end);
}

function field(text: string, name: string): string {
  const lines = text.split("\n");
  const start = lines.findIndex((candidate) => candidate.startsWith(`- **${name}**`));
  if (start === -1) throw new Error(`no field ${name}`);
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => !line.startsWith("  "));
  return [lines[start], ...(end === -1 ? rest : rest.slice(0, end))].join("\n");
}

describe("the record of each agent's user-level hooks", () => {
  test.each(AGENT_SECTIONS)("%s has every field and cites its sources", (heading) => {
    const text = section(heading);
    for (const name of FIELDS) expect(field(text, name).length).toBeGreaterThan(name.length + 8);
    expect(field(text, "Sources:")).toMatch(/https:\/\/\S+/);
  });

  test("it records the hook file and its home variable for every agent", () => {
    expect(field(section("Claude Code"), "User hook file:")).toContain("CLAUDE_CONFIG_DIR");
    expect(field(section("Codex CLI"), "User hook file:")).toContain("$CODEX_HOME/hooks.json");
    expect(field(section("Gemini CLI"), "User hook file:")).toContain("GEMINI_CLI_HOME");
    expect(field(section("Cursor"), "User hook file:")).toContain("~/.cursor/hooks.json");
    expect(field(section("GitHub Copilot CLI"), "User hook file:")).toContain("$COPILOT_HOME/hooks/");
  });

  test("it settles the questions that the user scope depends on", () => {
    expect(field(section("Cursor"), "Claude Code import:")).toContain("~/.claude/settings.json");
    expect(field(section("Cursor"), "User hook file:")).toContain(
      `(\`cursor-agent\`) loads the user file, so that is ${UNVERIFIED}`,
    );
    expect(field(section("Codex CLI"), "Hook trust:")).toContain("trust follows the hook's hash");
    expect(field(section("Codex CLI"), "Project hooks load:")).toContain('trust_level = "trusted"');
    expect(field(section("Gemini CLI"), "Project hooks load:")).toContain("trustedFolders.json");
    expect(field(section("Codex CLI"), "Command execution:")).toContain("-lc <command>");
  });

  test("it marks what it could not confirm and names the command that ari registers", () => {
    expect(DOCUMENT.split(UNVERIFIED).length - 1).toBeGreaterThanOrEqual(AGENT_SECTIONS.length);
    expect(section("What ari takes from this")).toContain(USER_COMMAND);
    expect(section("What ari takes from this")).toContain("`sh -c '<the same text>'`");
  });
});
