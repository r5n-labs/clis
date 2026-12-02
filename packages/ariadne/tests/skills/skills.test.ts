import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { skillText } from "../../src/services/skills/template";
import { ari, ariJson } from "../helpers/cli";
import { createRepo, type TestRepo } from "../helpers/git-repo";

type Change = { agent: string; scope: string; file: string; action: string; skill: string };
type Listing = { agents: { agent: string; files: { scope: string; file: string; installed: boolean }[] }[] };
type Option = { flag: string; alias?: string };
type CommandDescription = { name: string; options: Option[]; commands: CommandDescription[] };
type CliDescription = { options: Option[]; commands: CommandDescription[] };

const PROJECT_FILES = {
  claude: ".claude/skills/ariadne/SKILL.md",
  codex: ".agents/skills/ariadne/SKILL.md",
  cursor: ".cursor/skills/ariadne/SKILL.md",
  gemini: ".gemini/skills/ariadne/SKILL.md",
};
const MAX_DESCRIPTION_LENGTH = 1024;
const FRONT_MATTER = /^---\n([\s\S]*?)\n---\n/;
const CODE_SPAN = /`(ari [^`]*)`/g;

let repo: TestRepo;

beforeEach(async () => {
  repo = await createRepo({ initialise: false });
  repo.write("README.md", "# fixture\n");
  await repo.commitAll("base");
});

afterEach(() => {
  repo.dispose();
});

async function skills(action: string, agent: string, ...rest: string[]): Promise<Change> {
  return ariJson<Change>(repo, ["skills", action, "--agent", agent, ...rest]);
}

describe("the skill text", () => {
  test("has front matter that every agent accepts and that triggers on an .ari/ directory", () => {
    const text = skillText();
    const yaml = FRONT_MATTER.exec(text)?.[1];
    expect(yaml).toBeDefined();
    const front = Bun.YAML.parse(yaml ?? "") as { name: string; description: string };
    expect(Object.keys(front).sort()).toEqual(["description", "name"]);
    expect(front.name).toBe("ariadne");
    expect(front.name).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
    expect(front.description).toContain(".ari/");
    expect(front.description.length).toBeLessThanOrEqual(MAX_DESCRIPTION_LENGTH);
  });

  test("names only commands and options that the CLI has, and leaves the human-only commands to people", async () => {
    const result = await ari(repo, ["--help", "--json"]);
    const description = JSON.parse(result.stdout) as CliDescription;
    const globals = description.options.flatMap((option) => [option.flag, option.alias]);
    const spans = [...skillText().matchAll(CODE_SPAN)].map((match) => match[1] ?? "");
    expect(spans.length).toBeGreaterThan(10);

    for (const span of spans) {
      const words = span.split(" ").slice(1);
      const [name, child] = words;
      if (name === undefined || name.startsWith("-")) continue;
      const command = description.commands.find((candidate) => candidate.name === name);
      expect({ command: name, known: command !== undefined }).toEqual({ command: name, known: true });
      const group = command?.commands ?? [];
      const target = group.length > 0 ? group.find((candidate) => candidate.name === child) : command;
      expect({ known: target !== undefined, span }).toEqual({ known: true, span });
      const options = [...globals, ...(target?.options ?? []).flatMap((option) => [option.flag, option.alias])];
      for (const flag of words.filter((word) => word.startsWith("-"))) {
        expect({ flag, known: options.includes(flag), span }).toEqual({ flag, known: true, span });
      }
    }

    const human = skillText().split("## What only people do")[1] ?? "";
    for (const command of ["ari approve", "ari amend", "ari resolve", "ari trust"]) {
      expect(human).toContain(`\`${command}\``);
      expect(skillText().split("## What only people do")[0]).not.toContain(`\`${command}`);
    }
  });
});

describe("ari skills install and uninstall", () => {
  test.each(Object.entries(PROJECT_FILES))(
    "%s: writes %s once and removes it with the directories it made",
    async (agent, file) => {
      repo.write(".claude/skills/other/SKILL.md", "---\nname: other\ndescription: Someone else's\n---\n");

      expect(await skills("install", agent)).toEqual({
        action: "created",
        agent,
        file,
        scope: "project",
        skill: "ariadne",
      });
      expect(repo.read(file)).toBe(skillText());
      expect((await skills("install", agent)).action).toBe("unchanged");
      expect(repo.read(file)).toBe(skillText());

      expect((await skills("uninstall", agent)).action).toBe("removed");
      expect(existsSync(join(repo.root, file))).toBe(false);
      expect(existsSync(join(repo.root, file, "..", ".."))).toBe(agent === "claude");
      expect(repo.read(".claude/skills/other/SKILL.md")).toContain("name: other");
      expect((await skills("uninstall", agent)).action).toBe("unchanged");
    },
  );

  test("refuses a skill of the same name that ari did not write, and never removes it", async () => {
    const own = "---\nname: ariadne\ndescription: The team's own notes\n---\nKeep this.\n";
    repo.write(PROJECT_FILES.claude, own);

    const refused = await ari(repo, ["skills", "install", "--agent", "claude", "--json"]);
    expect(refused.exitCode).toBe(1);
    expect(JSON.parse(refused.stdout).error.message).toBe(`${PROJECT_FILES.claude} exists and ari did not write it`);
    expect(repo.read(PROJECT_FILES.claude)).toBe(own);
    expect((await skills("uninstall", "claude")).action).toBe("unchanged");
    expect(repo.read(PROJECT_FILES.claude)).toBe(own);
  });

  test("brings an edited or outdated skill back to the current text, and still removes it", async () => {
    await skills("install", "gemini");
    repo.write(PROJECT_FILES.gemini, `${skillText()}\nA line someone added.\n`);

    expect((await skills("install", "gemini")).action).toBe("updated");
    expect(repo.read(PROJECT_FILES.gemini)).toBe(skillText());

    repo.write(PROJECT_FILES.gemini, `${skillText()}\nAnother line.\n`);
    expect((await skills("uninstall", "gemini")).action).toBe("removed");
    expect(existsSync(join(repo.root, ".gemini"))).toBe(false);
  });

  test("user scope writes under the home directory and list reports both scopes", async () => {
    const installed = await skills("install", "codex", "--scope", "user");
    expect(installed).toMatchObject({ action: "created", file: "~/.agents/skills/ariadne/SKILL.md", scope: "user" });
    const home = join(repo.parent, "home", ".agents/skills/ariadne/SKILL.md");
    expect(readFileSync(home, "utf8")).toBe(skillText());
    expect(existsSync(join(repo.root, ".agents"))).toBe(false);

    await skills("install", "claude");
    const listing = await ariJson<Listing>(repo, ["skills", "list"]);
    expect(listing.agents.map((agent) => agent.agent)).toEqual(["claude", "codex", "gemini", "cursor"]);
    expect(listing.agents[0]?.files).toEqual([
      { file: PROJECT_FILES.claude, installed: true, scope: "project" },
      { file: "~/.claude/skills/ariadne/SKILL.md", installed: false, scope: "user" },
    ]);
    expect(listing.agents[1]?.files.map((file) => file.installed)).toEqual([false, true]);

    expect((await skills("uninstall", "codex", "--scope", "user")).action).toBe("removed");
    expect(existsSync(home)).toBe(false);
  });

  test("rejects an unknown agent or scope as a usage error", async () => {
    const agent = await ari(repo, ["skills", "install", "--agent", "copilot"]);
    expect(agent.exitCode).toBe(2);
    expect(agent.stderr).toContain('ari has no skill integration for "copilot"');
    const scope = await ari(repo, ["skills", "install", "--agent", "claude", "--scope", "global"]);
    expect(scope.exitCode).toBe(2);
    expect(scope.stderr).toContain('Unknown scope "global"');
    expect((await ari(repo, ["skills", "install"])).exitCode).toBe(2);
  });
});

describe("ari init --skills", () => {
  test("installs the skill for each agent, and an unknown agent writes nothing", async () => {
    const rejected = await ari(repo, ["init", "--skills", "claude,amp"]);
    expect(rejected.exitCode).toBe(2);
    expect(existsSync(join(repo.root, ".ari"))).toBe(false);

    const result = await ariJson<{ skills: Change[] }>(repo, ["init", "--skills", "claude,cursor"]);
    expect(result.skills.map(({ action, file }) => ({ action, file }))).toEqual([
      { action: "created", file: PROJECT_FILES.claude },
      { action: "created", file: PROJECT_FILES.cursor },
    ]);
    expect((await ariJson<{ skills: Change[] }>(repo, ["init", "--skills", "claude"])).skills[0]?.action).toBe(
      "unchanged",
    );
  });
});
