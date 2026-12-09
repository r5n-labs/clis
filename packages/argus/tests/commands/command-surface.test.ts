import { expect, test } from "bun:test";
import { cli, fixture } from "../helpers";

type CommandHelp = { name: string; tier: string; commands: CommandHelp[] };
type Retired = { path: string; replacement: string; hint?: string };

const RETIRED: [string[], string][] = [
  [["check"], "argus run --dry-run"],
  [["verify"], "argus report verify"],
  [["report", "evidence"], "argus report show"],
  [["report", "batch"], "argus report export"],
  [["report", "html"], "argus report export --html"],
  [["config", "show"], "argus config --json"],
  [["config", "preset", "add"], "argus config preset"],
  [["config", "preset", "upgrade"], "argus config preset comment-contradictions"],
  [["config", "question", "add"], "argus config question"],
  [["config", "question", "edit"], "argus config question"],
  [["config", "question", "remove"], "argus config question"],
];
const UPGRADE_HINT = 'argus config question <group> <id> --remove"';

async function help(cwd: string) {
  const result = await cli(cwd, ["--help", "--json"]);
  expect(result.code).toBe(0);
  return JSON.parse(result.stdout) as { commands: CommandHelp[]; retired: Retired[] };
}

test("help lists four commands by tier and the subcommands of report and config", async () => {
  const f = fixture();
  const { commands } = await help(f.directory);
  expect(commands.map(({ name, tier }) => [name, tier])).toEqual([
    ["run", "primary"],
    ["report", "primary"],
    ["init", "advanced"],
    ["config", "advanced"],
  ]);
  const subcommands = (name: string) =>
    commands.find((command) => command.name === name)?.commands.map((command) => command.name);
  expect(subcommands("report")).toEqual(["create", "list", "show", "export", "verify"]);
  expect(subcommands("config")).toEqual(["preset", "question", "set"]);
  expect(subcommands("run")).toEqual([]);
  expect(subcommands("init")).toEqual([]);
});

test("text help starts with the CLI name and splits primary from advanced commands", async () => {
  const f = fixture();
  const result = await cli(f.directory, ["--help"]);
  expect(result.code).toBe(0);
  expect(result.stdout).toStartWith("Argus v");
  const primary = result.stdout.slice(result.stdout.indexOf("Commands:"), result.stdout.indexOf("More commands:"));
  const advanced = result.stdout.slice(result.stdout.indexOf("More commands:"));
  expect(primary).toMatch(/^\s+run\b/m);
  expect(primary).toMatch(/^\s+report\b/m);
  expect(primary).not.toMatch(/^\s+(init|config)\b/m);
  expect(advanced).toMatch(/^\s+init\b/m);
  expect(advanced).toMatch(/^\s+config\b/m);
});

test("every removed path is a retired entry with its replacement", async () => {
  const f = fixture();
  const { retired } = await help(f.directory);
  expect(retired.map((entry) => entry.path)).toEqual(RETIRED.map(([path]) => `argus ${path.join(" ")}`));
  for (const [path, replacement] of RETIRED) {
    const entry = retired.find((item) => item.path === `argus ${path.join(" ")}`);
    expect(entry?.replacement).toStartWith(replacement);
  }
  const upgrade = retired.find((entry) => entry.path === "argus config preset upgrade");
  expect(upgrade?.hint).toContain(UPGRADE_HINT);
  expect(upgrade?.hint).toContain("methods/comment-accuracy");
  expect(upgrade?.hint).toContain("tests/test-quality");
  expect(upgrade?.hint?.indexOf("--remove")).toBeLessThan(upgrade?.hint?.indexOf("argus config preset ") ?? 0);
});

test.each(RETIRED)(
  "%j exits 2 with a RetiredCommand hint, typed, through help and with --help",
  async (path, replacement) => {
    const f = fixture();
    for (const argv of [path, ["help", ...path], [...path, "--help"]]) {
      const result = await cli(f.directory, [...argv, "--json"]);
      expect(result.code).toBe(2);
      const { error } = JSON.parse(result.stdout);
      expect(error._tag).toBe("RetiredCommand");
      expect(error.message).toContain(`argus ${path.join(" ")}`);
      expect(error.hint).toContain(replacement);
    }
  },
);

test("typing preset upgrade shows its removal hint before the replacement", async () => {
  const f = fixture();
  const result = await cli(f.directory, ["config", "preset", "upgrade", "--json"]);
  expect(result.code).toBe(2);
  const { hint } = JSON.parse(result.stdout).error;
  expect(hint).toContain(UPGRADE_HINT);
  expect(hint.indexOf(UPGRADE_HINT)).toBeLessThan(hint.indexOf("comment-contradictions contract-explanations"));
});

test.each([[["--llm"]], [["--summary"]], [["--html", "out.html"]]])(
  "report create %j fails as an unknown option",
  async (option: string[]) => {
    const f = fixture();
    const result = await cli(f.directory, ["report", "create", "--config", f.loaded.path, ...option]);
    expect(result.code).toBe(2);
    expect(result.stdout + result.stderr).toContain(option[0] ?? "");
  },
);
