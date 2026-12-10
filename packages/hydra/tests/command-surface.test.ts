import { describe, expect, test } from "bun:test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { stripVTControlCharacters } from "node:util";
import { tempDirectoryFactory } from "@r5n/cli-core/testing";
import { API_URL_ENV } from "../src/github";
import type { HydraConfig } from "../src/types";
import { CLI_PATH, runHydra, SUCCESS, USAGE } from "./helpers/cli";
import { UNREACHABLE_API_URL } from "./helpers/fake-github";

const PACKAGE_ROOT = resolve(import.meta.dir, "..");
const URL = "https://github.com/acme/app";
const MENU_PROMPT = "What do you need?";
const MORE_PROMPT = "More commands:";
const UP = "\x1b[A";
const ENTER = "\r";
const ESCAPE = "\x1b";
const TERMINAL_COLUMNS = 160;
const TERMINAL_ROWS = 60;
const MENU_WAIT_MS = 10_000;
const POLL_MS = 20;
const SUPERVISE = /\bsupervise\b/;

const TIERS: Record<string, string> = {
  alerts: "advanced",
  cleanup: "advanced",
  doctor: "advanced",
  init: "primary",
  logs: "primary",
  profile: "advanced",
  remove: "advanced",
  service: "advanced",
  start: "primary",
  status: "primary",
  stop: "primary",
  supervise: "internal",
  update: "advanced",
};

const RETIRED: { path: string; replacement: string }[] = [
  { path: "create", replacement: "hydra start --create" },
  { path: "reconcile", replacement: "hydra cleanup --registrations" },
  { path: "service status", replacement: "hydra service" },
  { path: "service print", replacement: "hydra service install --dry-run" },
  { path: "profile list", replacement: "hydra profile" },
  { path: "profile default", replacement: "hydra profile <name> --default" },
  { path: "profile remove", replacement: "hydra profile <name> --remove" },
  { path: "alerts set", replacement: "hydra alerts <discord|command>" },
  { path: "alerts test", replacement: "hydra alerts --test" },
];

const { HYDRA_HOME: _inheritedHome, ...baseEnv } = process.env;
const tempRoot = tempDirectoryFactory("hydra-surface-");

function fixture(config: string) {
  const root = tempRoot();
  const home = join(root, "home");
  mkdirSync(join(root, "user"), { recursive: true });
  mkdirSync(home, { recursive: true });
  writeFileSync(join(home, "config.json"), config);
  const env = {
    ...baseEnv,
    [API_URL_ENV]: UNREACHABLE_API_URL,
    HOME: join(root, "user"),
    HYDRA_HOME: home,
    NO_COLOR: "1",
  };
  return { env, home, root, run: (argv: readonly string[]) => runHydra(argv, { cwd: root, env }) };
}

function healthy() {
  const config: HydraConfig = {
    defaultProfile: "main",
    profiles: {
      main: { directory: "runners", name: "runner", numberOfMachines: 1, os: "osx", provider: "github", url: URL },
    },
  };
  return fixture(JSON.stringify(config));
}

function documentText(path: string): string {
  return readFileSync(join(PACKAGE_ROOT, path), "utf8");
}

describe("tiers", () => {
  test("--help --json gives every command its tier", async () => {
    const result = await healthy().run(["--help", "--json"]);

    expect(result.exitCode).toBe(SUCCESS);
    const commands = JSON.parse(result.stdout).commands as { name: string; tier: string }[];
    expect(Object.fromEntries(commands.map(({ name, tier }) => [name, tier]))).toEqual(TIERS);
  });

  test("text help hides supervise until help --all", async () => {
    const f = healthy();

    const plain = await f.run(["--help"]);
    const all = await f.run(["help", "--all"]);

    expect(plain.exitCode).toBe(SUCCESS);
    expect(plain.stdout).not.toMatch(/^\s+supervise\b/m);
    expect(plain.stdout).toContain("hydra help --all");
    expect(all.exitCode).toBe(SUCCESS);
    expect(all.stdout).toMatch(/^\s+supervise\b/m);
  });

  test("the interactive menu lists neither tier of commands with supervise", async () => {
    const f = healthy();
    const decoder = new TextDecoder();
    let raw = "";
    const terminal = new Bun.Terminal({
      cols: TERMINAL_COLUMNS,
      data: (_terminal, data) => {
        raw += decoder.decode(data);
      },
      rows: TERMINAL_ROWS,
    });
    const child = Bun.spawn([process.execPath, CLI_PATH, "--interactive"], { cwd: f.root, env: f.env, terminal });
    const output = () => stripVTControlCharacters(raw);
    const count = (text: string): number => output().split(text).length - 1;
    const waitFor = async (text: string, atLeast = 1): Promise<void> => {
      const deadline = Date.now() + MENU_WAIT_MS;
      while (count(text) < atLeast && Date.now() < deadline) await Bun.sleep(POLL_MS);
      expect(count(text)).toBeGreaterThanOrEqual(atLeast);
    };

    try {
      await waitFor(MENU_PROMPT);
      terminal.write(UP);
      terminal.write(UP);
      terminal.write(ENTER);
      await waitFor(MORE_PROMPT);
      await waitFor("doctor");
      const rootPrompts = count(MENU_PROMPT);
      terminal.write(ESCAPE);
      await waitFor(MENU_PROMPT, rootPrompts + 1);
      terminal.write(ESCAPE);

      expect(await child.exited).toBe(SUCCESS);
    } finally {
      child.kill();
      terminal.close();
    }
    expect(output()).toContain("status");
    expect(output()).toContain("cleanup");
    expect(output()).not.toMatch(SUPERVISE);
  });

  test("supervise --once still runs", async () => {
    const f = healthy();

    const result = await f.run(["supervise", "--once", "--home", f.home, "--check-interval", "0"]);

    expect(result.exitCode).toBe(SUCCESS);
  });
});

describe("retired commands", () => {
  test("--help --json lists each retired path with the bin in front", async () => {
    const result = await healthy().run(["--help", "--json"]);

    expect(JSON.parse(result.stdout).retired).toEqual(
      RETIRED.map(({ path, replacement }) => ({ path: `hydra ${path}`, replacement })),
    );
  });

  const forms = RETIRED.flatMap(({ path, replacement }) => {
    const words = path.split(" ");
    return [
      { argv: words, replacement },
      { argv: ["help", ...words], replacement },
      { argv: [...words, "--help"], replacement },
    ];
  });

  test.each(forms)(
    "$argv exits 2 and names $replacement, also with an unreadable config.json",
    async ({ argv, replacement }) => {
      const f = fixture("{broken");

      const text = await f.run(argv);
      const json = await f.run([...argv, "--json"]);

      expect(text.exitCode).toBe(USAGE);
      expect(text.output).toContain(`Run "${replacement}" instead.`);
      expect(json.exitCode).toBe(USAGE);
      expect(JSON.parse(json.stdout).error).toMatchObject({
        _tag: "RetiredCommand",
        hint: `Run "${replacement}" instead.`,
      });
    },
  );

  test.each(["README.md", "docs/reference.md", "schema.json"])("%s names no retired command form", (path) => {
    const text = documentText(path);

    for (const { path: retired } of RETIRED) expect(text).not.toMatch(new RegExp(`hydra ${retired}\\b`));
  });

  test("docs/upgrading.md maps every retired path to its replacement", () => {
    const lines = documentText("docs/upgrading.md").split("\n");

    for (const { path, replacement } of RETIRED) {
      const row = lines.find((line) => line.startsWith(`| \`hydra ${path}`));
      expect(row).toBeDefined();
      expect(row).toContain(replacement.replace("|", "\\|"));
    }
  });
});
