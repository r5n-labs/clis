import assert from "node:assert/strict";
import * as fs from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { response } from "./reference-planner";

type Summary = { cached: number; checked: number; files: number; pending: number; targets: number };
type Plan = { results: { path: string }[]; summary: Summary };

const PINNED = resolve(import.meta.dir, "../../node_modules/.bin/argus");
const [newer = "", older = PINNED] = process.argv.slice(2).map((path) => resolve(path));
if (!newer) throw new Error("usage: bun argus/scripts/answers-test.ts <program> [<older program>]");

const HOST = "127.0.0.1";
const UNSURE = "insufficient_context";
const UNSURE_MARK = "the stand-in is unsure here";
const ANSWER_LIMIT = "1000";
const BLOOD = "**/*.blood";
const SOURCES: Record<string, string> = {
  "label.gd": 'extends Node\nfunc text() -> String:\n\treturn "ready"\n',
  "player.gd":
    "extends Node\nclass_name Player\nfunc score() -> int:\n\treturn 7\nfunc report() -> int:\n\treturn score()\n",
  "player.tscn":
    '[gd_scene format=3]\n[ext_resource type="Script" path="res://player.gd" id="1"]\n[node name="Player" type="Node"]\nscript = ExtResource("1")\n',
  "price.test.ts":
    'import { expect, test } from "bun:test";\nimport { price } from "./price";\ntest("adds the tax", () => {\n  expect(price(10)).toBe(12);\n});\n',
  "price.ts": `import { tax } from "./tax";\n/** ${UNSURE_MARK} */\nexport function price(net: number): number {\n  return net + tax(net);\n}\n`,
  "tax.ts":
    "export function tax(net: number): number {\n  return net * 0.2;\n}\nexport class Rates {\n  all = [0.2];\n}\n",
  "texts/en.po": 'msgid ""\nmsgstr "Language: en\\n"\n\nmsgid "start"\nmsgstr "Start game"\n',
  "texts/pl.po": 'msgid ""\nmsgstr "Language: pl\\n"\n\nmsgid "start"\nmsgstr "Rozpocznij grę"\n',
  "widget.tsx": "export const Widget = () => <div>Ready</div>;\n",
};
const CHANGES: Record<string, string> = {
  "player.gd":
    "extends Node\nclass_name Player\nfunc score() -> int:\n\treturn 8\nfunc report() -> int:\n\treturn score()\n",
  "tax.ts":
    "export function tax(net: number): number {\n  return net * 0.23;\n}\nexport class Rates {\n  all = [0.23];\n}\n",
};
const FOX = "namespace zoo\n\npub fn older(age: u64) -> u64 { age + 1 }\n";

const scratch = fs.realpathSync(fs.mkdtempSync(join(tmpdir(), "argus-answers-")));
let asked = 0;
const server = Bun.serve({
  async fetch(request) {
    asked += 1;
    const body = await request.text();
    const payload = JSON.parse(body);
    const unsure =
      body.includes(UNSURE_MARK) &&
      Object.values<{ criteria: object }>(payload.questions).every(({ criteria }) => UNSURE in criteria);
    return Response.json(response(payload, unsure ? UNSURE : ""));
  },
  hostname: HOST,
  port: 0,
});
const ENVIRONMENT = {
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_NOSYSTEM: "1",
  HOME: scratch,
  PATH: `${dirname(process.execPath)}:${process.env.PATH}`,
  TYPESAFE_API_KEY: "fixture-key",
  TYPESAFE_API_URL: `http://${HOST}:${server.port}/v1/review`,
};

async function run(directory: string, command: string[]): Promise<string> {
  const child = Bun.spawn(command, {
    cwd: directory,
    env: ENVIRONMENT,
    stderr: "pipe",
    stdin: "ignore",
    stdout: "pipe",
  });
  const [stdout, stderr] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text()]);
  assert.equal(await child.exited, 0, `${command.join(" ")} exited ${child.exitCode}\n${stdout}${stderr}`);
  return stdout;
}

function write(directory: string, files: Record<string, string>): void {
  for (const [path, text] of Object.entries(files)) {
    fs.mkdirSync(dirname(join(directory, path)), { recursive: true });
    fs.writeFileSync(join(directory, path), text);
  }
}

const plan = async (program: string, directory: string): Promise<Plan> =>
  JSON.parse(await run(directory, [program, "run", "--dry-run", "--base", "HEAD", "--json"]));

async function review(program: string, directory: string): Promise<number> {
  const before = asked;
  await run(directory, [program, "run", "--base", "HEAD", "--limit", ANSWER_LIMIT]);
  return asked - before;
}

async function project(name: string, include: string[] | undefined): Promise<string> {
  const directory = join(scratch, name);
  const file = join(directory, ".argus/config.json");
  write(directory, SOURCES);
  const git = (...words: string[]) =>
    run(directory, ["git", "-c", "user.name=a", "-c", "user.email=a@example.invalid", ...words]);
  await git("init", "-q");
  await git("add", ".");
  await git("commit", "-q", "-m", "Start");
  write(directory, CHANGES);
  await run(directory, [older, "init", "--preset", "all"]);
  const { include: _written, ...config } = JSON.parse(fs.readFileSync(file, "utf8"));
  fs.writeFileSync(file, JSON.stringify(include ? { ...config, include } : config));
  return directory;
}

async function keepsAnswers(name: string, include?: string[]): Promise<string> {
  const directory = await project(name, include);
  const first = await review(older, directory);
  assert.ok(first > 0, `${name}: the older argus asked nothing`);
  assert.equal(await review(older, directory), 0, `${name}: the older argus did not finish its review`);
  const former = await plan(older, directory);
  assert.ok(former.summary.checked > 0, `${name}: the older argus saved no answer`);

  const current = await plan(newer, directory);
  assert.deepEqual(current.summary, former.summary, `${name}: the plan changed`);
  assert.deepEqual(current.results, former.results, `${name}: the answers changed`);
  assert.equal(await review(newer, directory), 0, `${name}: the update asked again`);
  console.log(`answers-test: ${name}: ${first} requests before the update, 0 after it`);
  return directory;
}

try {
  const byDefault = await keepsAnswers("default include");
  const explicit = await keepsAnswers("own include", ["**/*.ts", "**/*.tsx", "**/*.gd", "**/*.tscn", "**/*.po"]);
  for (const directory of [byDefault, explicit]) write(directory, { "zoo.blood": FOX });
  const pending = async (directory: string) => (await plan(newer, directory)).summary.pending;
  assert.ok((await pending(byDefault)) > 0, "the default include does not read Blood");
  assert.equal(await pending(explicit), 0, "an own include got Blood files");
  await run(byDefault, [newer, "config", "set", "exclude", JSON.stringify([".argus/**", BLOOD])]);
  assert.equal(await pending(byDefault), 0, `excluding ${BLOOD} does not leave them out`);
  console.log("answers-test: ok");
} finally {
  await server.stop(true);
  fs.rmSync(scratch, { force: true, recursive: true });
}
