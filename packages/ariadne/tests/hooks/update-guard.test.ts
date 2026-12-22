import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { evaluateHook } from "../../src/services/hooks/policy";
import { hookAdapter } from "../../src/services/hooks/registry";
import { startedTask } from "../helpers/cli";
import { seededRepo, type TestRepo } from "../helpers/git-repo";
import type { ContractFields } from "../helpers/tasks";

type Decision = { kind: string; reason?: string };

const CLAUDE = hookAdapter("claude");
const UPDATE_REASON =
  "'ari update --apply' replaces the ari that every hook and gate runs, and applies only from a person's terminal; ask a person to run it, and use 'ari update --dry-run' to see the command";
const FIELDS: ContractFields = {
  checks: { feature: { run: "test -f src/feature.txt" } },
  criteria: [{ checks: ["feature"], id: "AC-1", text: "The feature file exists" }],
  scope: ["src/**"],
  title: "Add the feature",
};
const NAMES = ["ari", "ariadne"];
const APPLYING = [
  "{ari} update --apply",
  "{ari} update --apply --json",
  "{ari} --json update --apply",
  "{ari} update --apply=true",
  "bunx @r5n/{ari} update --apply",
  "/usr/local/bin/{ari} update --apply",
  'bash -lc "cd /tmp && {ari} update --apply"',
  'echo "$({ari} update --apply)"',
  "tmux new-session -d -s up {ari} update --apply",
  "npx -d @r5n/{ari} update --apply",
];
const ALLOWED = [
  "{ari} update",
  "{ari} update --json",
  "{ari} update --dry-run",
  "{ari} update -d",
  "{ari} update --apply --dry-run",
  "{ari} update --apply -d --json",
  "{ari} update --notify off",
  'git commit -m "docs: {ari} update --apply needs a terminal"',
  'grep -rn "{ari} update --apply" docs',
];

const saved = process.env.HOME;
let base: string;
let outside: string;
let shared: TestRepo;

beforeAll(async () => {
  shared = await seededRepo({ "src/app.ts": "a\n" });
  await startedTask(shared, FIELDS);
});

afterAll(() => {
  shared.dispose();
  process.env.HOME = saved;
});

function fixture(): void {
  base = realpathSync(mkdtempSync(join(tmpdir(), "ari-update-guard-")));
  outside = join(base, "outside");
  mkdirSync(join(base, "home"), { recursive: true });
  mkdirSync(outside, { recursive: true });
  process.env.HOME = join(base, "home");
}

afterEach(() => {
  process.env.HOME = saved;
  if (base !== undefined) rmSync(base, { force: true, recursive: true });
});

async function shell(command: string, cwd: string): Promise<Decision> {
  const outcome = await evaluateHook({ command, cwd, event: "before-shell", paths: [], tool: null }, CLAUDE);
  return outcome.decision as Decision;
}

function named(template: string): string[] {
  return NAMES.map((name) => template.replaceAll("{ari}", name));
}

describe("the before-shell hook keeps ari update --apply with a person's terminal", () => {
  test.each(APPLYING.flatMap(named))("denies %s outside every repository", async (command) => {
    fixture();
    expect(await shell(command, outside)).toEqual({ kind: "deny", reason: UPDATE_REASON });
  });

  test.each(APPLYING.flatMap(named))("denies %s in a governed repository with the same reason", async (command) => {
    fixture();
    expect(await shell(command, shared.root)).toEqual({ kind: "deny", reason: UPDATE_REASON });
  });

  test.each(ALLOWED.flatMap(named))("allows %s outside every repository", async (command) => {
    fixture();
    expect((await shell(command, outside)).kind).toBe("allow");
  });
});
