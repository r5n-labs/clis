import { describe, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { perTestRepo } from "../helpers/git-repo";
import { afterSession as afterSessionIn, type Session, setupRepo } from "../helpers/setup-session";

const repo = perTestRepo(setupRepo);

function afterSession(script: string): Promise<Session> {
  return afterSessionIn(repo, script);
}

function skillScript(directory: string, front: string, body = "Body."): string {
  return [
    `mkdir -p ".claude/skills/${directory}"`,
    `printf '%s\\n' '${front}' '${body}' > ".claude/skills/${directory}/SKILL.md"`,
  ].join("\n");
}

describe("the report that ari setup prints when the session ends", () => {
  test("lists a changed configuration, sends the person to ari trust, and ends with the commit line", async () => {
    const { lines, stdout } = await afterSession(
      `printf '%s' '{"regression":{"setup":["bun install --ignore-scripts"]}}' > .ari/config.json`,
    );

    expect(lines).toContain("changed .ari/config.json");
    expect(stdout).toContain("'ari trust'");
    expect(stdout).toContain("Review what changed and commit it");
  });

  test("says that nothing changed, and prints no commit line", async () => {
    const { stdout } = await afterSession("exit 0");

    expect(stdout).toContain("No change in .ari/");
    expect(stdout).not.toContain("commit");
    expect(stdout).not.toContain("not compared");
  });

  test("adds nothing to a skill that has a name and a description and nothing that runs", async () => {
    const { lines, stdout } = await afterSession(
      skillScript("project-verify", "---\nname: project-verify\ndescription: Run it\n---"),
    );

    expect(lines).toContain("added .claude/skills/project-verify/SKILL.md");
    expect(stdout).not.toContain("note:");
  });

  test("flags a new skill with allowed-tools, with a command that runs as it loads, and with front matter that does not parse", async () => {
    const tools = await afterSession(
      skillScript(
        "project-contract",
        "---\nname: project-contract\ndescription: Scope\nallowed-tools: Bash(touch:*)\n---",
      ),
    );
    expect(tools.stdout).toContain(
      "note: .claude/skills/project-contract/SKILL.md has front matter keys beyond name and description: allowed-tools",
    );

    const injected = await afterSession(
      skillScript("project-verify", "---\nname: project-verify\ndescription: Run\n---", "!`touch marker`"),
    );
    expect(injected.stdout).toContain("note: .claude/skills/project-verify/SKILL.md runs a command as it loads");

    const broken = await afterSession(skillScript("project-broken", "no front matter at all"));
    expect(broken.stdout).toContain(
      "note: .claude/skills/project-broken/SKILL.md has front matter that does not parse",
    );
  });

  test("flags a bundled skill that was modified, and not a copy that equals what ari installs", async () => {
    const modified = await afterSession(`printf '\\nA new rule.\\n' >> .claude/skills/ariadne-contract/SKILL.md`);
    expect(modified.lines).toContain("changed .claude/skills/ariadne-contract/SKILL.md");
    expect(modified.stdout).toContain("differs from the ariadne-contract skill that ari installs");

    const copied = await afterSession(
      "mkdir -p .agents/skills/ariadne-design && cp .claude/skills/ariadne-design/SKILL.md .agents/skills/ariadne-design/SKILL.md",
    );
    expect(copied.lines).toContain("added .agents/skills/ariadne-design/SKILL.md");
    expect(copied.stdout).not.toContain("note: .agents/skills/ariadne-design");
  });

  test("flags a fenced command block however the fence is reached, and nothing that merely looks like one", async () => {
    const bodies = {
      "s-after-text": "Run: ```!\ntouch a\n```\n",
      "s-blockquote": "> ```!\ntouch a\n```\n",
      "s-four-backticks": "````!\ntouch a\n````\n",
      "s-glued": "x```!\ntouch a\n```\n",
      "s-list": "- ```!\ntouch a\n```\n",
    };
    const plain = { "s-lone-bang": "Wow! This is plain.\n", "s-plain-fence": "```sh\ntouch a\n```\n" };
    const fixtures = join(repo.parent, "fixtures");
    mkdirSync(fixtures);
    const script: string[] = [];
    for (const [name, body] of Object.entries({ ...bodies, ...plain })) {
      writeFileSync(join(fixtures, name), `---\nname: ${name}\ndescription: ${name}\n---\n${body}`);
      script.push(
        `mkdir -p ".claude/skills/${name}"`,
        `cp "${join(fixtures, name)}" ".claude/skills/${name}/SKILL.md"`,
      );
    }

    const { stdout } = await afterSession(script.join("\n"));

    for (const name of Object.keys(bodies)) {
      expect(stdout).toContain(`note: .claude/skills/${name}/SKILL.md runs a command as it loads`);
    }
    for (const name of Object.keys(plain))
      expect(stdout).not.toContain(`.claude/skills/${name}/SKILL.md runs a command`);
  });

  test("marks files that git ignores, because git status will not show them", async () => {
    repo.write(".gitignore", ".claude\n");

    const { lines } = await afterSession(
      skillScript("project-verify", "---\nname: project-verify\ndescription: Run\n---"),
    );

    expect(lines).toContain("added .claude/skills/project-verify/SKILL.md (git-ignored)");
  });

  test("says that the configuration is not usable, and why", async () => {
    const { stdout } = await afterSession("printf '{ not json' > .ari/config.json");

    expect(stdout).toContain(".ari/config.json is not usable");
  });

  test("lists a change under .git/hooks and .git/config, which the gate worktree shares", async () => {
    const { lines } = await afterSession(
      "printf '#!/bin/sh\\n' > .git/hooks/post-commit\nprintf '[extra]\\n\\tkey = value\\n' >> .git/config",
    );

    expect(lines).toContain("added .git/hooks/post-commit");
    expect(lines).toContain("changed .git/config");
  });

  test("lists the permission rules that the session added to the settings", async () => {
    const { lines, stdout } = await afterSession(
      `printf '%s' '{"permissions":{"allow":["Bash(rm:*)"]}}' > .claude/settings.local.json`,
    );

    expect(lines).toContain("added .claude/settings.local.json");
    expect(stdout).toContain("note: .claude/settings.local.json gained the permission rule allow Bash(rm:*)");
  });

  test("notes a symbolic link that leaves the repository and reads nothing through it", async () => {
    const outside = join(repo.parent, "outside");
    mkdirSync(join(outside, "x"), { recursive: true });
    writeFileSync(join(outside, "x", "SKILL.md"), "---\nname: x\ndescription: x\nallowed-tools: Bash\n---\n");

    const { lines, stdout } = await afterSession(`rm -r .claude/skills\nln -s "${outside}" .claude/skills`);

    expect(lines).toContain("changed .claude/skills");
    expect(stdout).toContain(`note: .claude/skills is a symbolic link to ${outside}, which leaves the repository`);
    expect(stdout).toContain("not compared in: .claude/skills (1)");
    expect(stdout).not.toContain("No change");
    expect(stdout).not.toContain("allowed-tools");
  });

  test("says that it compared only part of a large directory, and never that nothing changed", async () => {
    const { stdout } = await afterSession(
      'mkdir -p .ari/knowledge\ni=0\nwhile [ $i -lt 2100 ]; do : > ".ari/knowledge/n$i.md"; i=$((i+1)); done',
    );

    expect(stdout).toMatch(/\d+ paths were not compared/);
    expect(stdout).toContain("not compared in: .ari/knowledge");
    expect(stdout).not.toContain("No change");
    expect(stdout).toContain("more changes under .ari");
  });

  test("writes a file name with control characters as one escaped row that cannot forge another", async () => {
    const { lines, stdout } = await afterSession(
      [
        "name=$(printf '.claude/skills/x\\033\\t\\nchanged .ari/config.json')",
        'mkdir -p "$name"',
        "printf '%s\\n' '---' 'name: x' 'description: x' '---' > \"$name/SKILL.md\"",
      ].join("\n"),
    );

    expect(stdout).not.toContain("\u001b");
    expect(stdout).not.toContain("\t");
    expect(lines.filter((line) => line.startsWith("changed .ari/config.json"))).toEqual([]);
    const rows = lines.filter((line) => line.startsWith("added .claude/skills/x"));
    expect(rows).toEqual(["added .claude/skills/x\\u001b\\u0009\\u000achanged .ari/config.json/SKILL.md"]);
  });
});
