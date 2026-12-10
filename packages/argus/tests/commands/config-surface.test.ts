import { expect, test } from "bun:test";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { loadConfig } from "../../src/config/loader";
import { cli, fixture } from "../helpers";

const RETIRED_WORDS = [
  /\bconfig show\b/,
  /\bpreset add\b/,
  /\bpreset upgrade\b/,
  /\bquestion add\b/,
  /\bquestion edit\b/,
  /\bquestion remove\b/,
  /\badd\/edit\b/,
  /\bargus check\b/,
];
const QUESTION = {
  id: "side-effects",
  type: "choice",
  context: "target",
  instructions: "Does this method hide a side effect?",
  criteria: { hidden: "A side effect is hidden", clear: "No hidden side effect" },
  flag: ["hidden"],
};

async function configured() {
  const f = fixture();
  expect((await cli(f.loaded.root, ["init", "--config", f.loaded.path])).code).toBe(0);
  const outputs: string[] = [];
  const command = async (...args: string[]) => {
    const result = await cli(f.loaded.root, ["config", ...args, "--config", f.loaded.path]);
    outputs.push(result.stdout, result.stderr);
    return result;
  };
  const jsonFile = (name: string, value: unknown) => {
    const path = join(f.directory, name);
    writeFileSync(path, JSON.stringify(value));
    return path;
  };
  const config = () => loadConfig(f.loaded.path).config;
  const expectLiveCommands = () => {
    for (const word of RETIRED_WORDS) expect(outputs.join("\n")).not.toMatch(word);
  };
  return { ...f, command, jsonFile, config, expectLiveCommands };
}

function questionIds(questions: { id: string }[]): string[] {
  return questions.map((question) => question.id);
}

test("config prints the effective configuration without a terminal and with --json", async () => {
  const f = await configured();
  for (const args of [[], ["--json"]]) {
    const result = await f.command(...args);
    expect(result.code).toBe(0);
    const printed = JSON.parse(result.stdout);
    expect(printed.model).toBe(f.config().model);
    expect(questionIds(printed.questions.methods)).toEqual(["naming-accuracy"]);
  }
  f.expectLiveCommands();
});

test("config preset adds presets, rejects the retired ones and needs names outside a terminal", async () => {
  const f = await configured();
  expect((await f.command("preset", "architecture")).code).toBe(0);
  expect(questionIds(f.config().questions.classes)).toEqual(["architecture-ownership"]);
  for (const name of ["comments", "tests"]) {
    const result = await f.command("preset", name);
    expect(result.code).toBe(1);
    expect(result.stdout + result.stderr).toContain(`Unknown preset: ${name}`);
    expect(result.stdout + result.stderr).toContain("comment-contradictions");
  }
  expect((await f.command("preset", "all")).code).toBe(0);
  const ids = Object.values(f.config().questions).flatMap(questionIds);
  expect(ids).not.toContain("comment-accuracy");
  expect(ids).not.toContain("test-quality");
  const missing = await f.command("preset");
  expect(missing.code).toBe(2);
  expect(missing.stdout + missing.stderr).toContain("argus config preset <names...>");
  f.expectLiveCommands();
});

test("adding the changes preset says which commands need --base", async () => {
  const f = await configured();
  const result = await f.command("preset", "changes");
  expect(result.code).toBe(0);
  const output = result.stdout + result.stderr;
  expect(output).toContain("--base");
  for (const command of ["run", "run --dry-run", "report create"]) expect(output).toContain(command);
  f.expectLiveCommands();
});

test("config question adds, patches and removes a question while keeping cached answers", async () => {
  const f = await configured();
  f.write("example.gd", "func value():\n    return 1\n");
  await f.evaluate();
  const cache = join(f.loaded.stateDir, "cache");
  const cached = readdirSync(cache, { recursive: true });
  expect((await f.command("question", "methods", "--file", f.jsonFile("add.json", QUESTION))).code).toBe(0);
  expect(questionIds(f.config().questions.methods)).toEqual(["naming-accuracy", "side-effects"]);
  const duplicate = await f.command("question", "methods", "--file", f.jsonFile("again.json", QUESTION));
  expect(duplicate.code).toBe(1);
  expect(duplicate.stdout + duplicate.stderr).toContain("argus config question <group> <id> --file");
  const patch = f.jsonFile("patch.json", { instructions: "Does it hide a write?" });
  expect((await f.command("question", "methods", "side-effects", "--file", patch)).code).toBe(0);
  expect(f.config().questions.methods[1]?.instructions).toBe("Does it hide a write?");
  expect((await f.command("question", "methods", "naming-accuracy", "--remove")).code).toBe(0);
  expect(questionIds(f.config().questions.methods)).toEqual(["side-effects"]);
  expect(readdirSync(cache, { recursive: true })).toEqual(cached);
  f.expectLiveCommands();
});

test.each([
  [["question", "methods", "--remove"], "--remove needs a question ID"],
  [["question", "methods", "side-effects", "--remove", "--file", "patch.json"], "Choose either --remove or --file"],
  [["question", "methods"], "--file"],
  [["question", "methods", "naming-accuracy"], "--file"],
])("config %j exits 2 outside a terminal with a hint naming live options", async (args, message) => {
  const f = await configured();
  const result = await f.command(...args);
  expect(result.code).toBe(2);
  expect(result.stdout + result.stderr).toContain(message);
  f.expectLiveCommands();
});

test("config set saves a value and needs both the key and the value", async () => {
  const f = await configured();
  expect((await f.command("set", "maxQuestions", "16")).code).toBe(0);
  expect(f.config().maxQuestions).toBe(16);
  for (const args of [["set"], ["set", "maxQuestions"]]) expect((await f.command(...args)).code).toBe(2);
  const invalid = await f.command("set", "maxQuestions", "zero");
  expect(invalid.code).toBe(1);
  expect(invalid.stdout + invalid.stderr).toContain("maxQuestions");
  expect(readFileSync(f.loaded.path, "utf8")).toContain('"maxQuestions": 16');
  f.expectLiveCommands();
});
