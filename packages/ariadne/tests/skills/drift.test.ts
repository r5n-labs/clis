import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { KNOWLEDGE_KINDS } from "../../src/domain/knowledge";
import { BUILTIN_PACKS, GATE_KINDS } from "../../src/domain/packs";
import { agentsBlockText } from "../../src/services/agents-md";
import { MCP_TOOLS } from "../../src/services/mcp/tools";
import { SKILLS, skillsFor } from "../../src/services/skills/registry";
import { SKILL_MARKER } from "../../src/services/skills/template";
import { ari } from "../helpers/cli";
import { createRepo, type TestRepo } from "../helpers/git-repo";
import { type CliDescription, findDrift, type Vocabulary } from "./drift";

const MAX_DESCRIPTION_LENGTH = 300;
const MAX_SKILL_BYTES = 2560;
const FRONT_MATTER = /^---\n([\s\S]*?)\n---\n/;
const WHEN_TO_LOAD = /\bUse (?:it )?when(?:ever)?\b/;
const HUMAN_ONLY_HEADING = "## What only people do";
const LOAD_TIME_COMMAND = /!`|```!/;
const HUMAN_ONLY_COMMANDS = ["ari approve", "ari amend", "ari resolve", "ari trust", "ari snapshot restore"];

let repo: TestRepo;
let vocabulary: Vocabulary;

beforeAll(async () => {
  repo = await createRepo({ initialise: false });
  const result = await ari(repo, ["--help", "--json"]);
  vocabulary = {
    cli: JSON.parse(result.stdout) as CliDescription,
    gates: GATE_KINDS,
    kinds: KNOWLEDGE_KINDS,
    packs: BUILTIN_PACKS.map((pack) => pack.name),
    tools: MCP_TOOLS.map((tool) => tool.name),
  };
});

afterAll(() => {
  repo.dispose();
});

describe("the drift guard", () => {
  test("accepts commands, flags, tools, packs, gates and kinds that exist", () => {
    const text = [
      'Run `ari new "<title>" --pack feature --scope "src/**"` and then `ari knowledge search <query>`.',
      '`ari snapshot --reason "design ready"`, `ari snapshot show <id>` and `ari review --argus-verdicts` work.',
      'Record it with `ari note --global --kind decision "<text>"`; `ari_check` and `ari_snapshot_show` do the same.',
      "| Gate | Passes when |",
      "| --- | --- |",
      "| `artifact` | the file exists |",
      "",
      "| Work | Pack |",
      "| --- | --- |",
      "| a defect | `bugfix` |",
      "Use the `tdd` and `refactor` packs, and the `review` gate.",
      "```markdown",
      "pack: spec-driven",
      "```",
    ].join("\n");

    expect(findDrift(text, vocabulary)).toEqual([]);
  });

  test("reports each kind of invented name once, with where it was found", () => {
    const text = [
      "Run `ari frobnicate` or `ari knowledge sarch <query>`, and `ari check --fast`.",
      "`ari mcp serve --loud` and the bare flag `--turbo` are made up, and so is `ari_teleport`.",
      "Use `ari new --pack hasty`, the `quick` pack, and the `vibes` gate.",
      'Run `ari note --global --kind sparkle "<text>"`.',
      "| Gate | Passes when |",
      "| --- | --- |",
      "| `psychic` | the stars align |",
      "",
      "| Work | Pack |",
      "| --- | --- |",
      "| a defect | `bugfixx` |",
      "```markdown",
      "pack: lenient",
      "- kind: telepathy",
      "```",
    ].join("\n");

    const found = findDrift(text, vocabulary).map(({ kind, name }) => `${kind} ${name}`);

    expect(found.sort()).toEqual(
      [
        "command frobnicate",
        "command knowledge sarch",
        "flag --fast",
        "flag --loud",
        "flag --turbo",
        "tool ari_teleport",
        "pack hasty",
        "pack quick",
        "pack bugfixx",
        "pack lenient",
        "gate vibes",
        "gate psychic",
        "gate telepathy",
        "kind sparkle",
      ].sort(),
    );
  });

  test("ignores commands that are not ari's and placeholders", () => {
    const text = 'Run `git commit --no-verify`, `bun test --bail` and `ari block <id> --reason "<question>"`.';

    expect(findDrift(text, vocabulary)).toEqual([]);
  });
});

describe("the skills", () => {
  test("the first skill triggers on an .ari/ directory", () => {
    expect(SKILLS[0]?.description).toContain(".ari/");
  });

  test("are the seven that the design names, each under its own name, with the setup skill last", () => {
    expect(SKILLS.map((skill) => skill.name)).toEqual([
      "ariadne",
      "ariadne-design",
      "ariadne-contract",
      "ariadne-implement",
      "ariadne-review",
      "ariadne-memory",
      "ariadne-setup",
    ]);
  });

  test("exactly one skill is for people only, it is ariadne-setup, and Claude Code alone gets it", () => {
    expect(SKILLS.filter((skill) => skill.personOnly).map((skill) => skill.name)).toEqual(["ariadne-setup"]);
    expect(SKILLS.filter((skill) => skill.agents !== null).map((skill) => [skill.name, skill.agents])).toEqual([
      ["ariadne-setup", ["claude"]],
    ]);
    expect(skillsFor("claude").map((skill) => skill.name)).toEqual(SKILLS.map((skill) => skill.name));
    for (const agent of ["codex", "gemini", "cursor"]) {
      expect(skillsFor(agent).map((skill) => skill.name)).toEqual(
        SKILLS.filter((skill) => !skill.personOnly).map((skill) => skill.name),
      );
    }
  });

  test("no skill names ari setup or ari probe, so none can send an agent to start the launcher", () => {
    for (const skill of SKILLS) expect(skill.text).not.toMatch(/\bari (?:setup|probe)\b/);
  });

  describe.each(SKILLS.map((skill) => [skill.name, skill] as const))("%s", (_name, skill) => {
    test("names only commands, flags, MCP tools, packs, gates and kinds that exist", () => {
      expect(findDrift(skill.text, vocabulary)).toEqual([]);
    });

    test("has front matter under the name of its directory, and the person-only key only when it is for people", () => {
      const yaml = FRONT_MATTER.exec(skill.text)?.[1];
      expect(yaml).toBeDefined();
      const front = Bun.YAML.parse(yaml ?? "") as Record<string, unknown>;
      expect(Object.keys(front).sort()).toEqual(
        skill.personOnly ? ["description", "disable-model-invocation", "name"] : ["description", "name"],
      );
      expect(front).toEqual({
        description: skill.description,
        ...(skill.personOnly ? { "disable-model-invocation": true } : {}),
        name: skill.name,
      });
      expect(front.name).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
      expect(skill.text).toContain(SKILL_MARKER);
      expect(skill.text.startsWith(`---\nname: ${skill.name}\ndescription: ${skill.description}\n`)).toBe(true);
    });

    test("says when to load it, in at most 300 characters, and stays small", () => {
      expect(skill.description).toMatch(WHEN_TO_LOAD);
      expect(skill.description.length).toBeLessThanOrEqual(MAX_DESCRIPTION_LENGTH);
      expect(Buffer.byteLength(skill.text)).toBeLessThanOrEqual(MAX_SKILL_BYTES);
    });

    test("holds no marker that makes Claude Code run a command when the skill loads", () => {
      expect(skill.text).not.toMatch(LOAD_TIME_COMMAND);
    });

    test("ends with what only people do and never tells the agent to run those commands", () => {
      const [before = "", after = ""] = skill.text.split(HUMAN_ONLY_HEADING);
      expect(after).not.toContain("\n## ");
      for (const command of HUMAN_ONLY_COMMANDS) expect(after).toContain(`\`${command}`);
      const instructed = before
        .split("\n")
        .filter((line) => HUMAN_ONLY_COMMANDS.some((command) => line.includes(command)));
      for (const line of instructed) expect(line).toMatch(/\b(?:ask|person)\b/i);
    });
  });

  test("the managed AGENTS.md block names only what exists", () => {
    expect(findDrift(agentsBlockText(null), vocabulary)).toEqual([]);
  });

  test("the MCP tools that the skills name are all in the tool table", () => {
    const named = SKILLS.flatMap((skill) => skill.text.match(/\bari_[a-z_]+\b/g) ?? []);
    expect(named.length).toBeGreaterThan(0);
    for (const tool of named) expect(vocabulary.tools).toContain(tool);
  });
});
