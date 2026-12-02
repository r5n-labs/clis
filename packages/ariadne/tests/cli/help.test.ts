import { afterEach, beforeEach, expect, test } from "bun:test";
import { version } from "../../package.json";
import { ari } from "../helpers/cli";
import { createRepo, type TestRepo } from "../helpers/git-repo";

type Description = {
  name: string;
  bin: string;
  commands: { name: string; json: boolean; commands: { name: string }[] }[];
};

const COMMANDS = [
  "init",
  "install",
  "uninstall",
  "doctor",
  "new",
  "list",
  "show",
  "ready",
  "start",
  "next",
  "check",
  "done",
  "amend",
  "block",
  "resolve",
  "approve",
  "snapshot",
  "scope",
  "hooks",
  "hook",
  "run",
  "review",
  "mcp",
  "skills",
  "agents",
  "trust",
];
const GROUPS = ["hooks", "mcp", "skills", "agents"];

let repo: TestRepo;

beforeEach(async () => {
  repo = await createRepo({ initialise: false });
});

afterEach(() => {
  repo.dispose();
});

test("--help --json describes every workflow and integration command for agents", async () => {
  const result = await ari(repo, ["--help", "--json"]);
  expect(result.exitCode).toBe(0);
  const description = JSON.parse(result.stdout) as Description;
  expect(description).toMatchObject({ bin: "ari", name: "Ariadne" });
  const names = description.commands.map((command) => command.name);
  expect(names).toEqual(expect.arrayContaining(COMMANDS));
  const reporting = description.commands.filter(
    (command) => COMMANDS.includes(command.name) && !GROUPS.includes(command.name),
  );
  expect(reporting.filter((command) => !command.json).map((command) => command.name)).toEqual(["hook"]);
  expect(description.commands.find((command) => command.name === "hooks")?.commands.map((child) => child.name)).toEqual(
    ["install", "uninstall", "list"],
  );
  expect(description.commands.find((command) => command.name === "mcp")?.commands.map((child) => child.name)).toEqual([
    "serve",
    "install",
    "uninstall",
    "list",
  ]);
  expect(
    description.commands.find((command) => command.name === "skills")?.commands.map((child) => child.name),
  ).toEqual(["install", "uninstall", "list"]);
  expect(
    description.commands.find((command) => command.name === "agents")?.commands.map((child) => child.name),
  ).toEqual(["list", "add", "remove", "detect"]);
  expect(
    description.commands.find((command) => command.name === "snapshot")?.commands.map((child) => child.name),
  ).toEqual(["list", "show", "restore"]);
});

test("--version --json reports the package version", async () => {
  const result = await ari(repo, ["--version", "--json"]);
  expect(JSON.parse(result.stdout)).toEqual({ bin: "ari", name: "Ariadne", version });
});
