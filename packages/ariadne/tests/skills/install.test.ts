import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { SKILLS } from "../../src/services/skills/registry";
import { SKILL_MARKER } from "../../src/services/skills/template";
import { ari, ariJson } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";

type Change = { agent: string; scope: string; file: string; action: string; skill: string; reason?: string };
type FileState = { scope: string; skill: string; file: string; installed: boolean; current: boolean };
type Listing = {
  skills: { name: string; description: string; agents: string[] }[];
  agents: { agent: string; label: string; files: FileState[] }[];
};

const SETUP_SKILL_NAME = "ariadne-setup";
const GENERAL_NAMES = [
  "ariadne",
  "ariadne-design",
  "ariadne-contract",
  "ariadne-implement",
  "ariadne-review",
  "ariadne-memory",
];
const NAMES = [...GENERAL_NAMES, SETUP_SKILL_NAME];
const NAMES_FOR = { claude: NAMES, codex: GENERAL_NAMES, cursor: GENERAL_NAMES, gemini: GENERAL_NAMES };
const DIRECTORIES = {
  claude: ".claude/skills",
  codex: ".agents/skills",
  cursor: ".cursor/skills",
  gemini: ".gemini/skills",
};
const FRONT_MATTER = /^---\n([\s\S]*?)\n---\n/;
const LEGACY_TEXT = `---\nname: ariadne\ndescription: The single skill of an older ari.\n---\n${SKILL_MARKER}\n\n# Ariadne\n\nThe old text.\n`;

const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n" }, { initialise: false }));

function file(agent: keyof typeof DIRECTORIES, skill: string): string {
  return `${DIRECTORIES[agent]}/${skill}/SKILL.md`;
}

async function skills(action: string, agent: string, ...rest: string[]): Promise<Change[]> {
  return ariJson<Change[]>(repo, ["skills", action, "--agent", agent, ...rest]);
}

function actions(changes: readonly Change[]): Record<string, string> {
  return Object.fromEntries(changes.map((change) => [change.skill, change.action]));
}

function frontMatter(text: string): Record<string, unknown> {
  return Bun.YAML.parse(FRONT_MATTER.exec(text)?.[1] ?? "") as Record<string, unknown>;
}

function textOf(name: string): string {
  const found = SKILLS.find((skill) => skill.name === name);
  if (found === undefined) throw new Error(`no skill ${name}`);
  return found.text;
}

describe("ari skills install and uninstall", () => {
  test.each(Object.keys(DIRECTORIES) as (keyof typeof DIRECTORIES)[])(
    "%s: writes one directory for each skill once, and removes them with the directories it made",
    async (agent) => {
      const names = NAMES_FOR[agent];
      repo.write(".claude/skills/other/SKILL.md", "---\nname: other\ndescription: Someone else's\n---\n");

      const first = await skills("install", agent);

      expect(first.map((change) => change.skill)).toEqual(names);
      expect(first.map((change) => change.file)).toEqual(names.map((name) => file(agent, name)));
      expect(new Set(first.map((change) => change.action))).toEqual(new Set(["created"]));
      for (const name of names) expect(repo.read(file(agent, name))).toBe(textOf(name));
      expect(existsSync(join(repo.root, file(agent, SETUP_SKILL_NAME)))).toBe(agent === "claude");
      const second = await skills("install", agent);
      expect(new Set(second.map((change) => change.action))).toEqual(new Set(["unchanged"]));
      for (const name of names) expect(repo.read(file(agent, name))).toBe(textOf(name));

      const removed = await skills("uninstall", agent);
      expect(removed.map((change) => change.skill)).toEqual(names);
      expect(new Set(removed.map((change) => change.action))).toEqual(new Set(["removed"]));
      for (const name of NAMES) expect(existsSync(join(repo.root, file(agent, name)))).toBe(false);
      expect(existsSync(join(repo.root, DIRECTORIES[agent]))).toBe(agent === "claude");
      expect(repo.read(".claude/skills/other/SKILL.md")).toContain("name: other");
      expect(new Set((await skills("uninstall", agent)).map((change) => change.action))).toEqual(
        new Set(["unchanged"]),
      );
    },
  );

  test("keeps the entry of the ariadne skill exactly as the single skill reported it", async () => {
    const [entry] = await skills("install", "claude");

    expect(JSON.stringify(entry)).toBe(
      '{"agent":"claude","file":".claude/skills/ariadne/SKILL.md","scope":"project","skill":"ariadne","action":"created"}',
    );
    const text = await ari(repo, ["skills", "install", "--agent", "claude"]);
    expect(text.stdout.split("\n")).toContain(
      'claude skill "ariadne" unchanged in .claude/skills/ariadne/SKILL.md (project scope)',
    );
  });

  test("keeps a receipt for each skill file, and none once they are removed", async () => {
    await skills("install", "claude");
    const receipts = join(repo.root, ".git/ari/skills.json");

    expect(Object.keys(JSON.parse(readFileSync(receipts, "utf8"))).sort()).toEqual(
      NAMES_FOR.claude.map((name) => file("claude", name)).sort(),
    );
    await skills("uninstall", "claude");

    expect(JSON.parse(readFileSync(receipts, "utf8"))).toEqual({});
  });

  test("--skill installs only the skills it names, and leaves the others alone", async () => {
    const chosen = await skills("install", "claude", "--skill", "ariadne-design,ariadne-memory");

    expect(chosen.map((change) => change.skill)).toEqual(["ariadne-design", "ariadne-memory"]);
    expect(existsSync(join(repo.root, file("claude", "ariadne")))).toBe(false);

    const rest = await skills("install", "claude");
    expect(actions(rest)).toEqual({
      ariadne: "created",
      "ariadne-contract": "created",
      "ariadne-design": "unchanged",
      "ariadne-implement": "created",
      "ariadne-memory": "unchanged",
      "ariadne-review": "created",
      "ariadne-setup": "created",
    });
    const some = await skills("uninstall", "claude", "--skill", "ariadne-review");
    expect(some.map((change) => change.skill)).toEqual(["ariadne-review"]);
    expect(existsSync(join(repo.root, file("claude", "ariadne-design")))).toBe(true);
  });

  test("--skill ariadne-setup writes only that skill, with the key that keeps a model from starting it", async () => {
    const chosen = await skills("install", "claude", "--skill", SETUP_SKILL_NAME);

    expect(chosen.map((change) => [change.skill, change.action])).toEqual([[SETUP_SKILL_NAME, "created"]]);
    expect(readdirSync(join(repo.root, ".claude/skills"))).toEqual([SETUP_SKILL_NAME]);
    const written = repo.read(file("claude", SETUP_SKILL_NAME));
    expect(written).toBe(textOf(SETUP_SKILL_NAME));
    expect(frontMatter(written)["disable-model-invocation"]).toBe(true);

    await skills("install", "claude", "--skill", "ariadne");
    expect(Object.keys(frontMatter(repo.read(file("claude", "ariadne")))).sort()).toEqual(["description", "name"]);
  });

  test("an ariadne-setup that ari did not write is refused for that skill only", async () => {
    const own = "---\nname: ariadne-setup\ndescription: The team's own setup notes\n---\nKeep this.\n";
    repo.write(file("claude", SETUP_SKILL_NAME), own);

    const result = await ari(repo, ["skills", "install", "--agent", "claude", "--json"]);

    expect(result.exitCode).toBe(1);
    const changes = JSON.parse(result.stdout) as Change[];
    expect(actions(changes)).toEqual({
      ariadne: "created",
      "ariadne-contract": "created",
      "ariadne-design": "created",
      "ariadne-implement": "created",
      "ariadne-memory": "created",
      "ariadne-review": "created",
      "ariadne-setup": "refused",
    });
    expect(changes.find((change) => change.action === "refused")?.reason).toBe(
      `${file("claude", SETUP_SKILL_NAME)} exists and ari did not write it`,
    );
    expect(repo.read(file("claude", SETUP_SKILL_NAME))).toBe(own);
  });

  test.each(["install", "uninstall"])(
    "%s --agent codex --skill ariadne-setup is a usage error that names the agent that gets it",
    async (action) => {
      const result = await ari(repo, ["skills", action, "--agent", "codex", "--skill", `ariadne,${SETUP_SKILL_NAME}`]);

      expect(result.exitCode).toBe(2);
      expect(result.stderr).toContain('ari does not install the skill "ariadne-setup" for codex');
      expect(result.stderr).toContain("It is for claude only");
      expect(existsSync(join(repo.root, ".agents"))).toBe(false);
    },
  );

  test("a skill that no agent gets lists only the skills of the agent that was asked for", async () => {
    const result = await ari(repo, ["skills", "install", "--agent", "codex", "--skill", "ariadne-nonsense"]);

    expect(result.exitCode).toBe(2);
    expect(result.stderr).toContain(`Choose one of: ${GENERAL_NAMES.join(", ")}`);
    expect(result.stderr).not.toContain(SETUP_SKILL_NAME);
  });

  test("a skill that ari did not write is refused for that skill only, and the others are written", async () => {
    const own = "---\nname: ariadne-review\ndescription: The team's own review notes\n---\nKeep this.\n";
    repo.write(file("claude", "ariadne-review"), own);

    const result = await ari(repo, ["skills", "install", "--agent", "claude", "--json"]);

    expect(result.exitCode).toBe(1);
    const changes = JSON.parse(result.stdout) as Change[];
    expect(actions(changes)).toEqual({
      ariadne: "created",
      "ariadne-contract": "created",
      "ariadne-design": "created",
      "ariadne-implement": "created",
      "ariadne-memory": "created",
      "ariadne-review": "refused",
      "ariadne-setup": "created",
    });
    expect(changes.find((change) => change.action === "refused")?.reason).toBe(
      `${file("claude", "ariadne-review")} exists and ari did not write it`,
    );
    expect(changes.filter((change) => change.reason !== undefined)).toHaveLength(1);
    expect(repo.read(file("claude", "ariadne-review"))).toBe(own);
    for (const name of NAMES.filter((candidate) => candidate !== "ariadne-review")) {
      expect(repo.read(file("claude", name))).toBe(textOf(name));
    }

    const text = await ari(repo, ["skills", "install", "--agent", "claude"]);
    expect(text.exitCode).toBe(1);
    expect(text.stdout).toContain(`refused: ${file("claude", "ariadne-review")} exists and ari did not write it`);
    expect(text.stdout).toContain("ari skills install --agent claude");

    const removed = await skills("uninstall", "claude");
    expect(removed.find((change) => change.skill === "ariadne-review")?.action).toBe("unchanged");
    expect(repo.read(file("claude", "ariadne-review"))).toBe(own);
    expect(existsSync(join(repo.root, file("claude", "ariadne")))).toBe(false);
  });

  test("brings an edited or outdated skill back to the current text, and still removes it", async () => {
    await skills("install", "gemini");
    repo.write(file("gemini", "ariadne-design"), `${textOf("ariadne-design")}\nA line someone added.\n`);

    const again = await skills("install", "gemini");

    expect(actions(again)["ariadne-design"]).toBe("updated");
    expect(Object.values(actions(again)).filter((action) => action === "updated")).toHaveLength(1);
    expect(repo.read(file("gemini", "ariadne-design"))).toBe(textOf("ariadne-design"));

    repo.write(file("gemini", "ariadne"), `${textOf("ariadne")}\nAnother line.\n`);
    const removed = await skills("uninstall", "gemini");
    expect(new Set(removed.map((change) => change.action))).toEqual(new Set(["removed"]));
    expect(existsSync(join(repo.root, ".gemini"))).toBe(false);
  });

  test("an installation that has only the old ariadne skill gets the others and a refreshed ariadne", async () => {
    repo.write(file("claude", "ariadne"), LEGACY_TEXT);
    const before = await ariJson<Listing>(repo, ["skills", "list"]);
    const project = before.agents[0]?.files.filter((state) => state.scope === "project") ?? [];
    expect(project.filter((state) => state.installed).map((state) => state.skill)).toEqual(["ariadne"]);
    expect(project.find((state) => state.skill === "ariadne")?.current).toBe(false);

    const upgraded = await skills("install", "claude");

    expect(actions(upgraded)).toEqual({
      ariadne: "updated",
      "ariadne-contract": "created",
      "ariadne-design": "created",
      "ariadne-implement": "created",
      "ariadne-memory": "created",
      "ariadne-review": "created",
      "ariadne-setup": "created",
    });
    expect(repo.read(file("claude", "ariadne"))).toBe(textOf("ariadne"));
  });

  test("user scope writes under the home directory and does not touch the repository", async () => {
    const installed = await skills("install", "codex", "--scope", "user");

    expect(installed.map((change) => change.file)).toEqual(GENERAL_NAMES.map((name) => `~/${file("codex", name)}`));
    expect(new Set(installed.map((change) => change.scope))).toEqual(new Set(["user"]));
    const home = join(repo.parent, "home", DIRECTORIES.codex);
    expect(readdirSync(home).sort()).toEqual([...GENERAL_NAMES].sort());
    expect(readFileSync(join(home, "ariadne-design", "SKILL.md"), "utf8")).toBe(textOf("ariadne-design"));
    expect(existsSync(join(repo.root, ".agents"))).toBe(false);

    expect(new Set((await skills("uninstall", "codex", "--scope", "user")).map((change) => change.action))).toEqual(
      new Set(["removed"]),
    );
    expect(existsSync(home)).toBe(false);
  });

  test("rejects an unknown agent, scope or skill as a usage error, and writes nothing", async () => {
    const agent = await ari(repo, ["skills", "install", "--agent", "copilot"]);
    expect(agent.exitCode).toBe(2);
    expect(agent.stderr).toContain('ari has no skill integration for "copilot"');
    const scope = await ari(repo, ["skills", "install", "--agent", "claude", "--scope", "global"]);
    expect(scope.exitCode).toBe(2);
    expect(scope.stderr).toContain('Unknown scope "global"');
    const skill = await ari(repo, [
      "skills",
      "install",
      "--agent",
      "claude",
      "--skill",
      "ariadne-design,ariadne-nonsense",
    ]);
    expect(skill.exitCode).toBe(2);
    expect(skill.stderr).toContain('ari has no skill named "ariadne-nonsense"');
    expect(skill.stderr).toContain(NAMES.join(", "));
    expect((await ari(repo, ["skills", "install"])).exitCode).toBe(2);
    expect(existsSync(join(repo.root, ".claude"))).toBe(false);
  });
});

describe("ari skills list", () => {
  test("names every skill with its description, and for each agent whether each file is installed and current", async () => {
    await skills("install", "claude");
    repo.write(file("claude", "ariadne-memory"), `${textOf("ariadne-memory")}\nedited\n`);
    await skills("install", "codex", "--skill", "ariadne");

    const listing = await ariJson<Listing>(repo, ["skills", "list"]);

    expect(listing.skills.map((skill) => skill.name)).toEqual(NAMES);
    expect(listing.skills.map((skill) => skill.description)).toEqual(SKILLS.map((skill) => skill.description));
    expect(Object.fromEntries(listing.skills.map((skill) => [skill.name, skill.agents]))).toEqual({
      ...Object.fromEntries(GENERAL_NAMES.map((name) => [name, ["claude", "codex", "gemini", "cursor"]])),
      [SETUP_SKILL_NAME]: ["claude"],
    });
    expect(listing.agents.map((agent) => agent.agent)).toEqual(["claude", "codex", "gemini", "cursor"]);
    const claude = listing.agents[0]?.files.filter((state) => state.scope === "project") ?? [];
    expect(claude.map((state) => [state.skill, state.installed, state.current])).toEqual(
      NAMES.map((name) => [name, true, name !== "ariadne-memory"]),
    );
    expect(claude[0]).toEqual({
      current: true,
      file: file("claude", "ariadne"),
      installed: true,
      scope: "project",
      skill: "ariadne",
    });
    const codex = listing.agents[1]?.files.filter((state) => state.scope === "project") ?? [];
    expect(codex.map((state) => state.skill)).toEqual(GENERAL_NAMES);
    expect(codex.filter((state) => state.installed).map((state) => state.skill)).toEqual(["ariadne"]);
    const user = listing.agents[0]?.files.filter((state) => state.scope === "user") ?? [];
    expect(user.map((state) => state.file)).toEqual(NAMES.map((name) => `~/${file("claude", name)}`));
    expect(user.some((state) => state.installed)).toBe(false);
  });

  test("prints each skill and what is missing or outdated for each agent", async () => {
    await skills("install", "claude");
    repo.write(file("claude", "ariadne-memory"), `${textOf("ariadne-memory")}\nedited\n`);
    await skills("uninstall", "claude", "--skill", "ariadne-review");

    const text = (await ari(repo, ["skills", "list"])).stdout;

    for (const skill of SKILLS) expect(text).toContain(`${skill.name}  ${skill.description}`);
    expect(text).toContain("claude  project 5 of 7 current; missing ariadne-review; outdated ariadne-memory");
    expect(text).toContain("claude  user not installed");
    expect(text).toContain("codex  project not installed");
  });

  test("counts the skills that each agent gets: seven for claude and six for the others", async () => {
    await skills("install", "claude");
    await skills("install", "codex");

    const text = (await ari(repo, ["skills", "list"])).stdout;

    expect(text).toContain("claude  project 7 of 7 current");
    expect(text).toContain("codex  project 6 of 6 current");
  });
});

describe("ari init --skills", () => {
  test("installs every skill for each agent, and an unknown agent writes nothing", async () => {
    const rejected = await ari(repo, ["init", "--skills", "claude,amp"]);
    expect(rejected.exitCode).toBe(2);
    expect(existsSync(join(repo.root, ".ari"))).toBe(false);

    const result = await ariJson<{ skills: Change[] }>(repo, ["init", "--skills", "claude,cursor"]);
    expect(result.skills.map(({ action, file: path }) => ({ action, file: path }))).toEqual([
      ...NAMES.map((name) => ({ action: "created", file: file("claude", name) })),
      ...GENERAL_NAMES.map((name) => ({ action: "created", file: file("cursor", name) })),
    ]);
    const again = await ariJson<{ skills: Change[] }>(repo, ["init", "--skills", "claude"]);
    expect(new Set(again.skills.map((change) => change.action))).toEqual(new Set(["unchanged"]));
  });

  test("writes the other skills and fails when one is not ari's", async () => {
    repo.write(file("claude", "ariadne-design"), "---\nname: ariadne-design\ndescription: Mine\n---\n");

    const result = await ari(repo, ["init", "--skills", "claude", "--json"]);

    expect(result.exitCode).toBe(1);
    expect(JSON.parse(result.stdout).error.message).toBe(
      `${file("claude", "ariadne-design")} exists and ari did not write it`,
    );
    expect(repo.read(file("claude", "ariadne-memory"))).toBe(textOf("ariadne-memory"));
  });
});
