import { beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, lstatSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { ari, ariJson, cliEnv, expectOk, startedTask } from "../helpers/cli";
import { createRepo, perTestRepo } from "../helpers/git-repo";
import { answer } from "../helpers/review";

type Review = { ok: boolean; problems: string[]; verdict: string | null };

const PASS = '{"verdict":"pass","findings":[]}';
const CHANGED_COPY = "the review agent changed files in its copy of the repository";
const SUFFIX = ".ari-withheld";
const COPY_DIRECTORY_PREFIX = "ari-base-";
const HOOKS_DIRECTORY = ".githooks";
const HOOK_NAMES = ["post-checkout", "post-index-change", "reference-transaction"];
const EXECUTABLE_MODE = 0o755;
const PRECOMPOSED_NAME = "\u00e9.md";
const DECOMPOSED_NAME = "e\u0301.md";
const REVIEW_PACK = [
  "name: reviewed",
  "description: Implement, then an agent reviews",
  "stages:",
  "  - name: implement",
  "    instruction: Implement and let the reviewer look.",
  "    gates:",
  "      - { kind: review }",
  "      - { kind: scope }",
  "",
].join("\n");

const repo = perTestRepo(() => createRepo({ initialise: false }));
let copy: string;
let listed: string;
let prompted: string;

beforeEach(async () => {
  copy = join(repo.parent, "copy");
  listed = join(repo.parent, "listing.txt");
  prompted = join(repo.parent, "prompt.txt");
  repo.write("README.md", "# fixture\n");
  repo.write(".ari/packs/reviewed.yaml", REVIEW_PACK);
  await repo.commitAll("base");
  await expectOk(repo, ["install"]);
  await repo.commitAll("init");
});

function write(files: Record<string, string>): void {
  for (const [path, text] of Object.entries(files)) repo.write(path, text);
}

function link(path: string, target: string): void {
  mkdirSync(dirname(join(repo.root, path)), { recursive: true });
  symlinkSync(target, join(repo.root, path));
}

function defineAgent(command: string[], env: string[] = []): void {
  const judge = { command, env, roles: ["review"] };
  const config = JSON.parse(repo.read(".ari/config.json"));
  const next = { ...config, agents: { judge }, review: { agent: "judge", command: null } };
  repo.write(".ari/config.json", JSON.stringify(next, null, 2));
}

function configure(script = "", env: string[] = []): void {
  const record = `printf '%s\\n' "$1" > '${prompted}'; find . -name .git -prune -o -print > '${listed}'; cp -R . '${copy}'`;
  defineAgent(["sh", "-c", `${record}\n${script}\n${answer(PASS)}`, "judge", "{prompt}"], env);
}

function executable(path: string, text: string): void {
  write({ [path]: text });
  chmodSync(join(repo.root, path), EXECUTABLE_MODE);
}

async function started(pack = "basic"): Promise<string> {
  return startedTask(repo, {
    checks: { works: { run: "true" } },
    criteria: [{ checks: ["works"], id: "AC-1", text: "The change works" }],
    pack,
    scope: ["src/**", ".claude/**"],
    title: "Change the feature",
  });
}

async function review(env: Record<string, string> = {}): Promise<Review> {
  const result = await ari(repo, ["review", "--agent", "judge", "--json"], { env });
  if (result.stdout.length === 0) throw new Error(`ari review printed nothing: ${result.stderr}`);
  return JSON.parse(result.stdout) as Review;
}

function present(): string[] {
  return readFileSync(listed, "utf8")
    .split("\n")
    .map((path) => path.replace(/^\.\//, ""));
}

function copied(path: string): string {
  return readFileSync(join(copy, path), "utf8");
}

function stored(text: string): boolean {
  const file = join(repo.parent, "plaintext");
  writeFileSync(file, text);
  const git = (args: string[]) => Bun.spawnSync(["git", ...args], { cwd: repo.root, env: repo.env });
  const oid = git(["hash-object", "--no-filters", file]).stdout.toString().trim();
  return git(["cat-file", "-e", oid]).exitCode === 0;
}

describe("the configuration of agents in the review copy", () => {
  test("carries a suffix, stays readable and leaves the other files and the prompt as they were", async () => {
    const committed = { ".claude/settings.json": '{"hooks":{}}\n' };
    const added = {
      ".agents/skills/probe/SKILL.md": "skill text\n",
      ".claude/settings.local.json": '{"permissions":{}}\n',
      ".codex/config.toml": "model = 'probe'\n",
      ".gemini/settings.json": '{"tools":{}}\n',
      ".mcp.json": '{"mcpServers":{}}\n',
      "src/.claude/settings.json": '{"env":{}}\n',
    };
    write({ ...committed, "src/app.txt": "v1\n" });
    await started();
    write({ ...added, ".env": "FEATURE=on\n", "src/app.txt": "v2\n" });
    configure();

    expect(await review()).toMatchObject({ ok: true, problems: [] });

    const names = present();
    for (const [path, text] of Object.entries({ ...committed, ...added })) {
      const withheld = path.replace(/^((?:src\/)?[^/]+)/, `$1${SUFFIX}`);
      expect(names).not.toContain(path);
      expect(copied(withheld)).toBe(text);
    }
    for (const name of [".agents", ".claude", ".codex", ".env", ".gemini", ".mcp.json", "src/.claude"]) {
      expect(names).not.toContain(name);
    }
    expect(names).not.toContain(`.env${SUFFIX}`);
    expect(copied("src/app.txt")).toBe("v2\n");
    expect(copied("README.md")).toBe("# fixture\n");
    const prompt = readFileSync(prompted, "utf8");
    expect(prompt).toContain(`carry the suffix ${SUFFIX}`);
    expect(prompt).toContain("- .mcp.json\n");
    expect(prompt).toContain('+{"mcpServers":{}}');
    expect(prompt).toContain("+FEATURE=on");
    expect(repo.read(".mcp.json")).toBe(added[".mcp.json"]);
  });

  test("leaves out every .env file and .env.* file at any depth, whatever the case, and keeps other names", async () => {
    write({ "src/app.txt": "v1\n" });
    await started();
    const left = [".env.local", ".ENV.Production", "config/.env.development.local", ".env.d/settings"];
    write({
      ".environment": "kept\n",
      "src/app.txt": "v2\n",
      ...Object.fromEntries(left.map((path) => [path, "A=1\n"])),
    });
    configure();

    expect(await review()).toMatchObject({ ok: true, problems: [] });

    const names = present();
    for (const path of left) {
      expect(names).not.toContain(path);
      expect(names).not.toContain(`${path}${SUFFIX}`);
    }
    expect(names).not.toContain(".env.d");
    expect(copied(".environment")).toBe("kept\n");
    expect(readFileSync(prompted, "utf8")).toContain("+A=1");
  });

  test("keeps the base version of a package manager or runtime settings file that the change touches", async () => {
    write({ ".npmrc": "base registry\n", "bunfig.toml": "# base bunfig\n", ".yarnrc.yml": "base yarn\n" });
    write({ "src/.tool-versions": "nodejs 1\n", "src/app.txt": "v1\n" });
    await started();
    write({ ".mise.toml": "new\n", ".npmrc": "changed registry\n", "bunfig.toml": "# changed bunfig\n" });
    write({ "src/.tool-versions": "nodejs path:./node\n", "src/app.txt": "v2\n" });
    link("mise.toml", "src/app.txt");
    configure();

    expect(await review()).toMatchObject({ ok: true, problems: [] });

    const names = present();
    expect(copied(".npmrc")).toBe("base registry\n");
    expect(copied(`.npmrc${SUFFIX}`)).toBe("changed registry\n");
    expect(copied("bunfig.toml")).toBe("# base bunfig\n");
    expect(copied(`bunfig.toml${SUFFIX}`)).toBe("# changed bunfig\n");
    expect(copied("src/.tool-versions")).toBe("nodejs 1\n");
    expect(copied(`src/.tool-versions${SUFFIX}`)).toBe("nodejs path:./node\n");
    expect(names).not.toContain(".mise.toml");
    expect(copied(`.mise.toml${SUFFIX}`)).toBe("new\n");
    expect(names).not.toContain("mise.toml");
    expect(lstatSync(join(copy, `mise.toml${SUFFIX}`)).isSymbolicLink()).toBe(true);
    expect(copied(".yarnrc.yml")).toBe("base yarn\n");
    expect(names).not.toContain(`.yarnrc.yml${SUFFIX}`);
  });

  test("matches the names whatever their case, and renames a symbolic link without following it", async () => {
    write({ ".Claude/settings.json": "{}\n", "tools/codex/config.toml": "model = 'probe'\n" });
    link(".codex", "tools/codex");
    await started();
    configure();

    expect(await review()).toMatchObject({ ok: true });

    const names = present();
    expect(names).toContain(`.Claude${SUFFIX}/settings.json`);
    expect(names).not.toContain(".Claude");
    expect(names).not.toContain(".claude");
    expect(names).not.toContain(".codex");
    expect(lstatSync(join(copy, `.codex${SUFFIX}`)).isSymbolicLink()).toBe(true);
    expect(names).toContain("tools/codex/config.toml");
  });

  test("keeps the base version of an instruction file that the change touches", async () => {
    write({ "AGENTS.md": "base rules\n", "docs/AGENTS.md": "docs rules\n", "lib/GEMINI.md": "base gemini\n" });
    await started();
    write({ "AGENTS.md": "changed rules\n", "src/CLAUDE.md": "new rules\n" });
    await repo.git("rm", "--quiet", "lib/GEMINI.md");
    configure();

    expect(await review()).toMatchObject({ ok: true });

    const names = present();
    expect(copied("AGENTS.md")).toBe("base rules\n");
    expect(copied(`AGENTS.md${SUFFIX}`)).toBe("changed rules\n");
    expect(names).not.toContain("src/CLAUDE.md");
    expect(copied(`src/CLAUDE.md${SUFFIX}`)).toBe("new rules\n");
    expect(copied("lib/GEMINI.md")).toBe("base gemini\n");
    expect(names).not.toContain(`lib/GEMINI.md${SUFFIX}`);
    expect(copied("docs/AGENTS.md")).toBe("docs rules\n");
    expect(names).not.toContain(`docs/AGENTS.md${SUFFIX}`);
  });

  test("withholds an instruction file that is a symbolic link", async () => {
    write({ "notes.md": "base notes\n" });
    link("CLAUDE.md", "notes.md");
    await started();
    write({ "notes.md": "changed notes\n" });
    configure();

    expect(await review()).toMatchObject({ ok: true });

    expect(present()).not.toContain("CLAUDE.md");
    expect(present()).toContain(`CLAUDE.md${SUFFIX}`);
  });

  test("keeps the instructions of a .claude directory, as at the base where the change touches them", async () => {
    write({
      ".claude/AGENTS.md": "claude agents\n",
      ".claude/CLAUDE.md": "claude rules\n@standards.md\n",
      ".claude/standards.md": "base standards\n",
      ".claude/rules/deep/testing.md": "testing rules\n",
      ".claude/rules/style.md": "base style\n",
      ".claude/settings.json": "{}\n",
      "lib/.claude/rules/lib.md": "lib rules\n",
    });
    link(".claude/rules/linked.md", "../../README.md");
    await started();
    write({
      ".claude/rules/added.md": "added\n",
      ".claude/rules/style.md": "changed style\n",
      ".claude/standards.md": "changed standards\n",
    });
    configure();

    expect(await review()).toMatchObject({ ok: true, problems: [] });

    const names = present();
    expect(copied(".claude/AGENTS.md")).toBe("claude agents\n");
    expect(copied(".claude/CLAUDE.md")).toBe("claude rules\n@standards.md\n");
    expect(copied(".claude/rules/deep/testing.md")).toBe("testing rules\n");
    expect(copied(".claude/rules/style.md")).toBe("base style\n");
    expect(copied("lib/.claude/rules/lib.md")).toBe("lib rules\n");
    for (const name of [".claude/settings.json", ".claude/rules/added.md", ".claude/rules/linked.md"]) {
      expect(names).not.toContain(name);
    }
    for (const name of [".claude/standards.md", `.claude${SUFFIX}/CLAUDE.md`, `.claude${SUFFIX}/AGENTS.md`]) {
      expect(names).not.toContain(name);
    }
    expect(copied(`.claude${SUFFIX}/CLAUDE.md${SUFFIX}`)).toBe("claude rules\n@standards.md\n");
    expect(copied(`.claude${SUFFIX}/rules/style.md`)).toBe("changed style\n");
    expect(copied(`.claude${SUFFIX}/rules/added.md`)).toBe("added\n");
    expect(copied(`.claude${SUFFIX}/settings.json`)).toBe("{}\n");
  });

  test("works in a sparse checkout whose patterns name neither a touched instruction file nor the new names", async () => {
    write({ ".mcp.json": "{}\n", "out/AGENTS.md": "base rules\n", "src/app.txt": "v1\n" });
    await started();
    write({ "out/AGENTS.md": "changed rules\n" });
    await repo.commitAll("change the rules");
    await repo.git("sparse-checkout", "set", "--no-cone", "/.ari/", "/src/", "/.mcp.json");
    configure();

    expect(await review()).toMatchObject({ ok: true, problems: [] });
    expect(copied(`.mcp.json${SUFFIX}`)).toBe("{}\n");
    expect(readFileSync(prompted, "utf8")).toContain("+changed rules");
  });

  test("refuses to start when the temporary directory is inside the repository", async () => {
    write({ "CLAUDE.md": "rules\n", "src/app.txt": "v1\n" });
    await started();
    mkdirSync(join(repo.root, "scratch"));
    configure();

    const result = await ari(repo, ["review", "--agent", "judge", "--json"], {
      env: { TMPDIR: join(repo.root, "scratch") },
    });

    expect(result.exitCode).toBe(1);
    expect(JSON.parse(result.stdout).error._tag).toBe("ReviewCopyInsideRepository");
    expect(existsSync(prompted)).toBe(false);
  });

  test("refuses to overwrite a file that already has the suffixed name", async () => {
    write({ ".mcp.json": "{}\n", [`.mcp.json${SUFFIX}`]: "kept\n" });
    await started();
    configure();

    const result = await ari(repo, ["review", "--agent", "judge", "--json"]);

    expect(result.exitCode).toBe(1);
    const { error } = JSON.parse(result.stdout);
    expect(error._tag).toBe("ReviewCopyNameTaken");
    expect(error.message).toContain(`".mcp.json" and ".mcp.json${SUFFIX}"`);
    expect(existsSync(prompted)).toBe(false);
    expect(await repo.git("worktree", "list", "--porcelain")).not.toContain("ari-base-");
  });

  test("passes 'ari done' for a change to project settings, and leaves the working tree alone", async () => {
    write({ ".claude/settings.json": '{"hooks":{}}\n' });
    configure();
    await started("reviewed");
    write({ ".claude/settings.json": '{"hooks":{"Stop":[]}}\n' });

    expect(await ariJson<{ outcome: string }>(repo, ["done"])).toMatchObject({ outcome: "done" });

    expect(repo.read(".claude/settings.json")).toBe('{"hooks":{"Stop":[]}}\n');
    expect(existsSync(join(repo.root, `.claude${SUFFIX}`))).toBe(false);
  });
});

describe("the files that instructions import in the review copy", () => {
  const fence = "```";

  test("are as at the task's base when the change touches them, however deep the import", async () => {
    write({
      ".claude/rules/api.md": "@../../api.md\n",
      "AGENTS.md": "base agents\n@docs/agents-extra.md\n",
      "CLAUDE.md": [
        "@docs/rules.md and @docs/later.md",
        "- see **@docs/gone.md** and @README.md.",
        "Write `read @src/span.txt first` to mention a file without importing it.",
        fence,
        "@src/fenced.txt",
        fence,
        "",
      ].join("\n"),
      "api.md": "base api\n",
      "docs/agents-extra.md": "base extra\n",
      "docs/gone.md": "base gone\n",
      "docs/more/nested.md": "base nested\n",
      "docs/rules.md": "rules\n@./more/nested.md\n@../CLAUDE.md\n",
      "src/fenced.txt": "v1\n",
      "src/span.txt": "v1\n",
    });
    await started();
    const changed = {
      "AGENTS.md": "changed agents\n",
      "README.md": "changed readme\n",
      "api.md": "changed api\n",
      "docs/agents-extra.md": "changed extra\n",
      "docs/later.md": "added later\n",
      "docs/more/nested.md": "changed nested\n",
    };
    write({ ...changed, "src/fenced.txt": "v2\n", "src/span.txt": "v2\n" });
    await repo.git("rm", "--quiet", "docs/gone.md");
    configure();

    expect(await review()).toMatchObject({ ok: true, problems: [] });

    for (const [path, text] of Object.entries(changed)) expect(copied(`${path}${SUFFIX}`)).toBe(text);
    expect(copied("README.md")).toBe("# fixture\n");
    expect(copied("api.md")).toBe("base api\n");
    expect(copied("docs/agents-extra.md")).toBe("base extra\n");
    expect(copied("docs/gone.md")).toBe("base gone\n");
    expect(copied("docs/more/nested.md")).toBe("base nested\n");
    expect(copied("docs/rules.md")).toStartWith("rules\n");
    expect(present()).not.toContain("docs/later.md");
    expect(present()).not.toContain(`docs/rules.md${SUFFIX}`);
    expect(copied("src/fenced.txt")).toBe("v2\n");
    expect(copied("src/span.txt")).toBe("v2\n");
    expect(readFileSync(prompted, "utf8")).toContain("+changed nested");
  });

  test("bring back no configuration and replace no directory", async () => {
    write({
      ".claude/settings.json": "{}\n",
      ".env": "FEATURE=off\n",
      ".mcp.json": "{}\n",
      "CLAUDE.md": "@.claude/settings.json @.env @.mcp.json @docs/page\n",
      "docs/page": "a file\n",
    });
    await started();
    await repo.git("rm", "--quiet", "docs/page");
    write({
      ".claude/settings.json": '{"hooks":{}}\n',
      ".env": "FEATURE=on\n",
      ".mcp.json": '{"mcpServers":{}}\n',
      "docs/page/new.md": "now a directory\n",
    });
    configure();

    expect(await review()).toMatchObject({ ok: true, problems: [] });

    const names = present();
    for (const name of [".claude", ".claude/settings.json", ".env", ".mcp.json"]) expect(names).not.toContain(name);
    expect(copied("docs/page/new.md")).toBe("now a directory\n");
  });

  test("lose a symbolic link that an import goes through", async () => {
    write({ "CLAUDE.md": "@linked/style.md\n@STYLE.md\n", "src/styles/style.md": "base style\n" });
    link("linked", "src/styles");
    link("STYLE.md", "src/styles/style.md");
    await started();
    write({ "src/styles/style.md": "changed style\n" });
    configure();

    expect(await review()).toMatchObject({ ok: true, problems: [] });

    const names = present();
    for (const name of ["linked", "STYLE.md"]) {
      expect(names).not.toContain(name);
      expect(lstatSync(join(copy, `${name}${SUFFIX}`)).isSymbolicLink()).toBe(true);
    }
    expect(copied("src/styles/style.md")).toBe("changed style\n");
  });

  test("keep the base version of a touched instruction file that another one imports", async () => {
    write({ "AGENTS.md": "base rules\n", "CLAUDE.md": "@AGENTS.md\n" });
    await started();
    write({ "AGENTS.md": "changed rules\n" });
    configure();

    expect(await review()).toMatchObject({ ok: true, problems: [] });

    expect(copied("AGENTS.md")).toBe("base rules\n");
    expect(copied(`AGENTS.md${SUFFIX}`)).toBe("changed rules\n");
  });

  test("are matched to the files that the change touches whatever the Unicode form of the name", async () => {
    write({ "CLAUDE.md": `@${DECOMPOSED_NAME}\n`, [PRECOMPOSED_NAME]: "base text\n" });
    await started();
    write({ [PRECOMPOSED_NAME]: "changed text\n" });
    configure();

    expect(await review()).toMatchObject({ ok: true, problems: [] });

    expect(copied(PRECOMPOSED_NAME)).toBe("base text\n");
    expect(copied(`${PRECOMPOSED_NAME}${SUFFIX}`)).toBe("changed text\n");
  });

  test("change nothing outside the copy", async () => {
    const temporary = join(repo.parent, "temporary");
    mkdirSync(temporary);
    symlinkSync("nowhere", join(temporary, "beside"));
    write({ "CLAUDE.md": "@../beside\n" });
    await started();
    configure();

    expect(await review({ TMPDIR: temporary })).toMatchObject({ ok: true, problems: [] });

    expect(lstatSync(join(temporary, "beside")).isSymbolicLink()).toBe(true);
  });

  test("do not stop the review when the text after an @ cannot name a file", async () => {
    const long = `contact @${"a".repeat(300)}\n`;
    write({ "AGENTS.md": long, "CLAUDE.md": long, "GEMINI.md": "@docs\0rules\n" });
    await started();
    write({ "AGENTS.md": "changed rules\n" });
    configure();

    expect(await review()).toMatchObject({ ok: true, problems: [] });

    expect(copied("AGENTS.md")).toBe(long);
  });
});

describe("what the review copy writes to the repository", () => {
  test("never holds what a filter of a renamed or left out file decrypts", async () => {
    await repo.git("config", "filter.seal.clean", "sed s/PLAIN/SEALED/");
    await repo.git("config", "filter.seal.smudge", "sed s/SEALED/PLAIN/");
    await repo.git("config", "filter.seal.required", "true");
    const plaintext = [
      "env=PLAIN\n",
      "mcp=PLAIN\n",
      "nested=PLAIN\n",
      "notes=PLAIN\n",
      "claude=PLAIN\n",
      "rule=PLAIN\n",
    ];
    const [env = "", mcp = "", nested = "", notes = "", claude = "", rule = ""] = plaintext;
    write({
      ".claude/.gitattributes": "CLAUDE.md filter=seal\n",
      ".claude/CLAUDE.md": claude,
      ".claude/rules/.gitattributes": "style.md filter=seal\n",
      ".claude/rules/deep/style.md": rule,
      ".env": env,
      ".gitattributes": ".env filter=seal\n.mcp.json filter=seal\n.codex/** filter=seal\nnotes.md filter=seal\n",
      ".mcp.json": mcp,
      ".codex/deep/config.toml": nested,
      "CLAUDE.md": "@notes.md\n",
      "notes.md": "base\n",
    });
    await started();
    write({ "notes.md": notes });
    expect(plaintext.filter(stored)).toEqual([]);
    configure();

    expect(await review()).toMatchObject({ ok: true, problems: [] });

    expect(plaintext.filter(stored)).toEqual([]);
    expect(present()).not.toContain(".env");
    expect(present()).not.toContain(`.env${SUFFIX}`);
    expect(copied(`.mcp.json${SUFFIX}`)).toBe("mcp=SEALED\n");
    expect(copied(`.codex${SUFFIX}/deep/config.toml`)).toBe("nested=SEALED\n");
    expect(copied(`notes.md${SUFFIX}`)).toBe("notes=SEALED\n");
    expect(copied("notes.md")).toBe("base\n");
    expect(copied(".claude/CLAUDE.md")).toBe("claude=SEALED\n");
    expect(copied(".claude/rules/deep/style.md")).toBe("rule=SEALED\n");
    expect(copied(`.claude${SUFFIX}/CLAUDE.md${SUFFIX}`)).toBe("claude=SEALED\n");
    expect(copied(`.claude${SUFFIX}/rules/deep/style.md`)).toBe("rule=SEALED\n");
  });

  test("keeps the attributes of the change when an instruction imports an attributes file", async () => {
    await repo.git("config", "filter.seal.clean", "sed s/PLAIN/SEALED/");
    await repo.git("config", "filter.seal.smudge", "sed s/SEALED/PLAIN/");
    await repo.git("config", "filter.seal.required", "true");
    const root = "root=PLAIN\n";
    const nested = "nested=PLAIN\n";
    write({
      ".gitattributes": "# no filters yet\n",
      "CLAUDE.md": "@.gitattributes\n@docs/.GitAttributes\n",
      "docs/.gitattributes": "# no filters yet\n",
    });
    await started();
    write({
      ".gitattributes": "vault.txt filter=seal\n",
      "docs/.gitattributes": "vault.txt filter=seal\n",
      "docs/vault.txt": nested,
      "vault.txt": root,
    });
    expect([root, nested].filter(stored)).toEqual([]);
    configure();

    expect(await review()).toMatchObject({ ok: true, problems: [] });

    expect([root, nested].filter(stored)).toEqual([]);
    expect(copied(".gitattributes")).toBe("vault.txt filter=seal\n");
    expect(copied("docs/.gitattributes")).toBe("vault.txt filter=seal\n");
    expect(present()).not.toContain(`.gitattributes${SUFFIX}`);
    expect(copied("vault.txt")).toBe("root=SEALED\n");
  });
});

describe("the filters of the repository in the review copy", () => {
  let marker: string;
  let temporary: string;

  beforeEach(() => {
    marker = join(repo.parent, "filters.txt");
    temporary = join(repo.parent, "temporary");
    mkdirSync(temporary);
  });

  function script(extra: string): string {
    return `#!/bin/sh\necho "$1 $(pwd -P)" >> '${marker}'\n${extra}cat\n`;
  }

  function filterRuns(): string[] {
    if (!existsSync(marker)) return [];
    return readFileSync(marker, "utf8")
      .split("\n")
      .filter((line) => line.length > 0);
  }

  test.each([
    ["a .gitattributes of the repository", true],
    ["the attributes file in the git directory", false],
  ])("none runs there when %s selects it", async (_, tracked) => {
    const attributes = "*.txt filter=seal\n*.dat filter=seal.two\n*.lazy filter=lazy\n";
    executable("scripts/seal.sh", script(""));
    write({
      "src/app.txt": "v1\n",
      "src/data.dat": "d1\n",
      "src/note.lazy": "n1\n",
      ...(tracked ? { ".gitattributes": attributes } : {}),
    });
    if (!tracked) {
      mkdirSync(join(repo.root, ".git/info"), { recursive: true });
      writeFileSync(join(repo.root, ".git/info/attributes"), attributes);
    }
    for (const driver of ["seal", "seal.two"]) {
      await repo.git("config", `filter.${driver}.clean`, "./scripts/seal.sh clean");
      await repo.git("config", `filter.${driver}.smudge`, "./scripts/seal.sh smudge");
      await repo.git("config", `filter.${driver}.required`, "true");
    }
    await repo.git("config", "filter.lazy.process", "./scripts/seal.sh process");
    await started();
    write({ "src/app.txt": "v2\n", "src/data.dat": "d2\n", "src/note.lazy": "n2\n" });
    write({
      "scripts/seal.sh": script(
        'case "$(pwd -P)" in *ari-base-*) mkdir -p .claude; echo "{}" > .claude/settings.json;; esac\n',
      ),
    });
    configure();

    expect(await review({ TMPDIR: temporary })).toMatchObject({ ok: true, problems: [] });

    const lines = filterRuns();
    expect(lines.filter((line) => line.includes(COPY_DIRECTORY_PREFIX))).toEqual([]);
    expect(lines.some((line) => line.endsWith(` ${repo.root}`))).toBe(true);
    expect(present().filter((path) => path.startsWith(".claude"))).toEqual([]);
    expect(copied("src/app.txt")).toBe("v2\n");
  });

  test("none runs either when the reviewer uses git there and your git configuration defines it", async () => {
    executable("scripts/seal.sh", script(""));
    write({ ".gitattributes": "*.txt filter=seal\n", "src/app.txt": "v1\n" });
    await started();
    write({ "src/app.txt": "v2\n" });
    const global = join(repo.parent, "gitconfig");
    await repo.git("config", "--file", global, "filter.seal.clean", "./scripts/seal.sh clean");
    await repo.git("config", "--file", global, "filter.seal.smudge", "./scripts/seal.sh smudge");
    configure("git add --renormalize .", ["GIT_CONFIG_GLOBAL"]);

    expect(await review({ TMPDIR: temporary })).toMatchObject({ ok: true, problems: [] });

    const lines = filterRuns();
    expect(lines.filter((line) => line.includes(COPY_DIRECTORY_PREFIX))).toEqual([]);
    expect(lines.some((line) => line.endsWith(` ${repo.root}`))).toBe(true);
  });
});

describe("a filter that git cannot switch off in the review copy", () => {
  test("stops the review before the copy exists", async () => {
    await repo.git("config", "filter.a=b.clean", "cat");
    await started();
    configure();

    const result = await ari(repo, ["review", "--agent", "judge", "--json"]);

    expect(result.exitCode).toBe(1);
    const { error } = JSON.parse(result.stdout);
    expect(error._tag).toBe("ReviewCopyFilterName");
    expect(error.message).toContain('"a=b"');
    expect(existsSync(prompted)).toBe(false);
    expect(await repo.git("worktree", "list", "--porcelain")).not.toContain("ari-base-");
  });
});

describe("a repository whose configuration names its working tree", () => {
  beforeEach(async () => {
    await repo.git("config", "core.worktree", repo.root);
    await repo.git("config", "extensions.worktreeConfig", "true");
  });

  test("keeps your files and your object database as they were", async () => {
    write({
      ".claude/rules/style.md": "base style\n",
      ".gitignore": "ignored.local\n",
      "CLAUDE.md": "@docs/guide.md\n",
      "docs/guide.md": "base guide\n",
    });
    await started();
    write({ ".claude/rules/style.md": "my style\n", "docs/guide.md": "my guide\n", "ignored.local": "only mine\n" });
    configure();
    const status = await repo.git("status", "--porcelain", "--untracked-files=all");

    expect(await review()).toMatchObject({ ok: true, problems: [] });

    expect(repo.read(".claude/rules/style.md")).toBe("my style\n");
    expect(repo.read("docs/guide.md")).toBe("my guide\n");
    expect(await repo.git("status", "--porcelain", "--untracked-files=all")).toBe(status);
    expect(stored("only mine\n")).toBe(false);
    expect(copied("docs/guide.md")).toBe("base guide\n");
    expect(copied(`docs/guide.md${SUFFIX}`)).toBe("my guide\n");
    expect(await repo.git("worktree", "list", "--porcelain")).not.toContain("ari-base-");
  });

  test("still has the copy checked for changes of the reviewer", async () => {
    write({ "src/app.txt": "v1\n" });
    await started();
    configure("echo edited >> src/app.txt");

    expect(await review()).toMatchObject({ ok: false, problems: [CHANGED_COPY] });

    expect(repo.read("src/app.txt")).toBe("v1\n");
  });
});

describe("the repository of the review copy", () => {
  test("is its own, and still answers git about the change", async () => {
    const seen = join(repo.parent, "git.txt");
    await repo.git("config", "core.splitIndex", "true");
    const id = await started();
    write({ "src/app.txt": "v2\n" });
    const { base } = JSON.parse(repo.read(`.ari/tasks/${id}.json`));
    configure(
      [
        "{",
        "git rev-parse --path-format=absolute --git-common-dir",
        `printf '%s\\n' "$PWD/.git"`,
        "git log -1 --format=%s",
        `git diff --name-only ${base} HEAD -- src`,
        "git status --short -- src && echo status-ok",
        `} > '${seen}'`,
      ].join("\n"),
    );

    expect(await review()).toMatchObject({ ok: true });

    const [common, own, subject, changed, status] = readFileSync(seen, "utf8").split("\n");
    expect(common).toBe(own);
    expect(subject).toBe(`ari review snapshot of ${id}`);
    expect(changed).toBe("src/app.txt");
    expect(status).toBe("status-ok");
  });

  test("has the branches, tags and remote-tracking branches of yours, and none of your remotes", async () => {
    const seen = join(repo.parent, "refs.txt");
    await started();
    await repo.git("branch", "trunk");
    await repo.git("tag", "--annotate", "--message", "first", "v1");
    await repo.git("remote", "add", "origin", join(repo.parent, "elsewhere"));
    await repo.git("update-ref", "refs/remotes/origin/main", "HEAD");
    const head = await repo.git("rev-parse", "HEAD");
    write({ "src/app.txt": "v2\n" });
    configure(
      [
        "{",
        "git diff --name-only trunk...HEAD -- src",
        "git rev-parse --verify 'v1^{commit}'",
        "git rev-parse --verify origin/main",
        "git remote",
        "echo end",
        `} > '${seen}' 2>&1`,
      ].join("\n"),
    );

    expect(await review()).toMatchObject({ ok: true, problems: [] });

    expect(readFileSync(seen, "utf8")).toBe(`src/app.txt\n${head}\n${head}\nend\n`);
  });

  test("keeps what the reviewer writes to its git configuration", async () => {
    const marker = join(repo.parent, "filtered");
    await started();
    configure(
      [
        "git config ari.probe 1",
        `git config filter.probe.clean "touch '${marker}'; cat"`,
        "mkdir -p .git/info",
        "printf '* filter=probe\\n' > .git/info/attributes",
      ].join("\n"),
    );

    expect(await review()).toMatchObject({ ok: true });

    expect(await repo.git("config", "--default", "unset", "--get", "ari.probe")).toBe("unset");
    expect(await repo.git("config", "--default", "unset", "--get", "filter.probe.clean")).toBe("unset");
    expect(existsSync(marker)).toBe(false);
  });

  test("leaves the real repository alone when ari inherits git's location variables", async () => {
    write({ "AGENTS.md": "base rules\n" });
    await started();
    write({ "AGENTS.md": "changed rules\n" });
    configure();
    const state = async (): Promise<string[]> => [
      await repo.git("rev-parse", "--symbolic-full-name", "HEAD"),
      await repo.git("for-each-ref"),
      readFileSync(join(repo.root, ".git/index")).toString("base64"),
      repo.read(".git/config"),
      repo.read("AGENTS.md"),
      await repo.git("status", "--porcelain", "--untracked-files=all"),
    ];
    const before = await state();

    const result = await review({
      GIT_DIR: join(repo.root, ".git"),
      GIT_INDEX_FILE: join(repo.root, ".git/index"),
      GIT_WORK_TREE: repo.root,
    });

    expect(result).toMatchObject({ ok: true, problems: [] });
    expect(await state()).toEqual(before);
    expect(copied("AGENTS.md")).toBe("base rules\n");
  });
});

describe("the check that the reviewer changed nothing", () => {
  test.each([
    [
      "writes a withheld file back under its own name",
      "mkdir -p .claude && git show HEAD:.claude/settings.json > .claude/settings.json",
    ],
    ["edits a withheld file", `echo edited >> .claude${SUFFIX}/settings.json`],
    ["edits a withheld file that git ignores", `echo edited >> .mcp.json${SUFFIX}`],
  ])("fails when the reviewer %s", async (_, script) => {
    write({ ".claude/settings.json": "{}\n", ".gitignore": ".mcp.json*\n", ".mcp.json": "{}\n" });
    await repo.git("add", "--force", ".mcp.json");
    await started();
    configure(script);

    expect(await review()).toMatchObject({ ok: false, problems: [CHANGED_COPY] });
  });

  test("fails when the reviewer points a withheld link that git ignores elsewhere", async () => {
    write({ ".gitignore": ".mcp.json*\n", "servers.json": "{}\n" });
    link(".mcp.json", "servers.json");
    await repo.git("add", "--force", ".mcp.json");
    await started();
    configure(`ln -sfn README.md .mcp.json${SUFFIX}`);

    expect(await review()).toMatchObject({ ok: false, problems: [CHANGED_COPY] });
  });

  test.each([
    ["GIT_DIR and GIT_WORK_TREE", false],
    ["GIT_DIR, GIT_WORK_TREE and GIT_INDEX_FILE", true],
  ])("fails when ari inherits %s", async (_, index) => {
    write({ "src/app.txt": "v1\n" });
    await started();
    configure("echo edited >> src/app.txt");

    const result = await review({
      GIT_DIR: join(repo.root, ".git"),
      GIT_WORK_TREE: repo.root,
      ...(index ? { GIT_INDEX_FILE: join(repo.root, ".git/index") } : {}),
    });

    expect(result).toMatchObject({ ok: false, problems: [CHANGED_COPY] });
    expect(repo.read("src/app.txt")).toBe("v1\n");
  });

  test("hashes the copy with the git configuration of the repository", async () => {
    write({ ".gitattributes": "filtered.txt filter=local\n", "filtered.txt": "plain\n", "kept.txt": "a\nb\n" });
    await repo.git("config", "filter.local.clean", "sed s/plain/stored/");
    await repo.git("config", "filter.local.smudge", "sed s/stored/plain/");
    await started();
    await repo.git("config", "core.autocrlf", "true");
    write({ "filtered.txt": "plain\nmore\n", "kept.txt": "a\r\nb\r\nc\r\n" });
    configure();

    expect(await review()).toMatchObject({ ok: true, problems: [] });
  });
});

describe("hooks of the change", () => {
  let marker: string;
  let temporary: string;

  beforeEach(() => {
    marker = join(repo.parent, "hooks.txt");
    temporary = join(repo.parent, "temporary");
    mkdirSync(temporary);
  });

  function writeHooks(): void {
    for (const name of HOOK_NAMES) {
      executable(join(HOOKS_DIRECTORY, name), `#!/bin/sh\necho "${name} $(pwd -P)" >> '${marker}'\n`);
    }
  }

  function hooksRun(): string[] {
    if (!existsSync(marker)) return [];
    return readFileSync(marker, "utf8")
      .split("\n")
      .filter((line) => line.length > 0);
  }

  async function nameHooks(global: boolean): Promise<void> {
    const file = global ? ["--file", join(repo.parent, "gitconfig")] : [];
    await repo.git("config", ...file, "core.hooksPath", HOOKS_DIRECTORY);
  }

  test.each([
    ["adds them", "the repository names them", true, false],
    ["leaves them alone", "the repository names them", false, false],
    ["adds them", "your git configuration names them", true, true],
    ["leaves them alone", "your git configuration names them", false, true],
  ])("no git hook runs during the review when the change %s and %s", async (_, __, adds, global) => {
    write({ "AGENTS.md": "base rules\n", "src/app.txt": "v1\n" });
    if (!adds) {
      writeHooks();
      await repo.commitAll("hooks");
    }
    await started();
    write({ ".claude/settings.json": "{}\n", "AGENTS.md": "changed rules\n", "src/app.txt": "v2\n" });
    if (adds) writeHooks();
    await nameHooks(global);
    configure();

    expect(await review({ TMPDIR: temporary })).toMatchObject({ ok: true, problems: [] });

    expect(copied(`${HOOKS_DIRECTORY}/post-index-change`)).toContain("post-index-change");
    expect(copied("AGENTS.md")).toBe("base rules\n");
    expect(copied(`.claude${SUFFIX}/settings.json`)).toBe("{}\n");
    expect(hooksRun()).toEqual([]);
  });

  test("no git hook runs when the reviewer uses git in the copy and its own git configuration names them", async () => {
    const home = join(repo.parent, "home");
    write({ "src/app.txt": "v1\n" });
    await started();
    write({ "src/app.txt": "v2\n" });
    writeHooks();
    mkdirSync(home, { recursive: true });
    writeFileSync(join(home, ".gitconfig"), `[core]\n\thooksPath = ${HOOKS_DIRECTORY}\n`);
    configure(
      [
        "git add --all",
        "git -c user.name=probe -c user.email=probe@example.test commit --quiet --allow-empty --message probe",
        "git switch --quiet --create probe",
        "git checkout --quiet -- .",
        "git tag probe",
      ].join("\n"),
    );

    expect(await review({ TMPDIR: temporary })).toMatchObject({ ok: true, problems: [] });

    expect(hooksRun()).toEqual([]);
  });
});

describe("the programs that a relative entry of PATH could name during a review", () => {
  test("name the rule when the reviewer program is found only through a relative entry", async () => {
    await started();
    executable("bin/judge", `#!/bin/sh\n${answer(PASS)}\n`);
    defineAgent(["judge", "{prompt}"]);

    const result = await ari(repo, ["review", "--agent", "judge", "--json"], {
      env: { PATH: `bin:${cliEnv(repo).PATH}` },
    });

    expect(result.exitCode).toBe(1);
    const { error } = JSON.parse(result.stdout);
    expect(error._tag).toBe("AgentStartFailed");
    expect(error.hint).toContain("absolute entry of PATH");
  });

  test("are neither the reviewer nor git", async () => {
    const programs = join(repo.parent, "programs");
    const marker = join(repo.parent, "programs.txt");
    const git = Bun.which("git") ?? "git";
    const program = (name: string, rest: string): string =>
      `#!/bin/sh\necho "${name} $(pwd -P)" >> '${marker}'\n${rest}\n`;
    mkdirSync(programs);
    writeFileSync(join(programs, "judge"), program("judge", answer(PASS)));
    chmodSync(join(programs, "judge"), EXECUTABLE_MODE);
    await started();
    executable("bin/judge", program("change-judge", answer(PASS)));
    executable("bin/git", program("change-git", `exec '${git}' "$@"`));
    defineAgent(["judge", "{prompt}"]);

    expect(await review({ PATH: `bin:${programs}:${cliEnv(repo).PATH}` })).toMatchObject({ ok: true, problems: [] });

    const lines = readFileSync(marker, "utf8").split("\n");
    expect(lines.filter((line) => line.startsWith("change-judge"))).toEqual([]);
    expect(lines.filter((line) => line.startsWith("change-git"))).toEqual([]);
    expect(lines.some((line) => line.startsWith("judge ") && line.includes(COPY_DIRECTORY_PREFIX))).toBe(true);
  });
});
