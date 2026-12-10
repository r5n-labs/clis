import { expect, test } from "bun:test";
import { readdirSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { cli, fixture } from "../helpers";

const SOURCE_MARKER = "ARGUS_SOURCE_MARKER";
const SMALL_REQUEST_BYTES = 4096;
const BLOCKING_SOURCE_BYTES = 8192;

async function initialised() {
  const f = fixture();
  f.write("example.gd", `func value():\n    return "${SOURCE_MARKER}"\n`);
  expect((await cli(f.loaded.root, ["init", "--config", f.loaded.path])).code).toBe(0);
  return { ...f, command: (args: string[]) => cli(f.loaded.root, [...args, "--config", f.loaded.path]) };
}

test("help and version describe the CLI as JSON", async () => {
  const f = fixture();
  const help = await cli(f.loaded.root, ["--help", "--json"]);
  expect(help.code).toBe(0);
  const description = JSON.parse(help.stdout);
  expect(description.bin).toBe("argus");
  expect(description.commands.map((command: { name: string }) => command.name)).toEqual([
    "run",
    "report",
    "init",
    "config",
  ]);
  const run = description.commands.find((command: { name: string }) => command.name === "run");
  expect(run.json).toBe(true);
  expect(run.options.map((option: { flag: string }) => option.flag)).toContain("--follow-up-limit");
  const version = await cli(f.loaded.root, ["--version", "--json"]);
  expect(version.code).toBe(0);
  expect(JSON.parse(version.stdout)).toMatchObject({ name: "Argus", bin: "argus" });
});

test("run --dry-run --json is a compact index without inline source, rubrics or duplicated instructions", async () => {
  const f = await initialised();
  const result = await f.command(["run", "--dry-run", "--json"]);
  expect(result.code).toBe(0);
  const document = JSON.parse(result.stdout);
  expect(document.summary).toMatchObject({ files: 1, pending: 1 });
  expect(document).not.toHaveProperty("contexts");
  expect(document).not.toHaveProperty("questions");
  expect(document.results).toHaveLength(1);
  expect(document.results[0]).not.toHaveProperty("instructions");
  expect(document.results[0]).toMatchObject({ path: "example.gd", question: "naming-accuracy", status: "pending" });
  expect(result.stdout).not.toContain(SOURCE_MARKER);
});

test("report create --json saves the snapshot that retrieval commands then read", async () => {
  const f = await initialised();
  const created = await f.command(["report", "create", "--json"]);
  expect(created.code).toBe(0);
  const document = JSON.parse(created.stdout);
  expect(document.snapshotId).toMatch(/^[a-f0-9]{64}$/);
  expect(document.verdictFile).toEndWith(".verdicts.json");
  expect(document.snapshotPath).toBe(join(f.loaded.stateDir, "reviews", `${document.snapshotId}.json`));
  expect(created.stdout).not.toContain(SOURCE_MARKER);
  const listed = JSON.parse((await f.command(["report", "list", "--json"])).stdout);
  expect(listed.snapshotId).toBe(document.snapshotId);
});

test("retrieval commands never write verdict templates", async () => {
  const f = await initialised();
  expect((await f.command(["report", "create"])).code).toBe(0);
  expect((await f.command(["report", "export", "--html", join(f.directory, "report.html")])).code).toBe(0);
  const reviews = join(f.loaded.stateDir, "reviews");
  const saved = readdirSync(reviews).sort();
  expect(saved.filter((name) => name.endsWith(".report-verdicts.json"))).toHaveLength(1);
  for (const args of [
    ["report", "list", "--json"],
    ["report", "export"],
    ["report", "list", "--include-verified"],
  ]) {
    const result = await f.command(args);
    expect(result.code).toBe(0);
    expect(readdirSync(reviews).sort()).toEqual(saved);
  }
  expect(JSON.parse((await f.command(["report", "list", "--json"])).stdout).entries).toEqual([]);
});

test("commands without a JSON mode reject --json as a usage error", async () => {
  const f = await initialised();
  for (const args of [
    ["config", "set", "maxQuestions", "4"],
    ["config", "preset", "naming"],
  ]) {
    const result = await f.command([...args, "--json"]);
    expect(result.code).toBe(2);
    expect(JSON.parse(result.stdout).error).toMatchObject({ _tag: "UsageError", exitCode: 2 });
  }
});

test("run and its dry run return exit code 1 for blocked checks after emitting exactly one document", async () => {
  const f = await initialised();
  unlinkSync(join(f.loaded.root, "example.gd"));
  f.write("large.gd", `func large():\n    return "${"x".repeat(BLOCKING_SOURCE_BYTES)}"\n`);
  expect((await f.command(["config", "set", "maxRequestBytes", String(SMALL_REQUEST_BYTES)])).code).toBe(0);
  for (const command of [["run", "--dry-run"], ["run"]]) {
    const result = await f.command([...command, "--json"]);
    expect(result.code).toBe(1);
    const document = JSON.parse(result.stdout);
    expect(document.summary.blocked).toBeGreaterThan(0);
    expect(document).not.toHaveProperty("error");
  }
});
