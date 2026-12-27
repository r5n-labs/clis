import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { initCommittedRepository, runProcess } from "./test-support";

type Question = { context?: string; flag?: string[]; id: string; include?: string[] };
type ArgusConfig = {
  exclude: string[];
  include: string[];
  maxRequestBytes: number;
  questions: Record<string, Question[]>;
  root: string;
};
type PlanReport = { results: { question: string }[]; summary: { blocked: number; checked: number } };

const REPOSITORY_ROOT = join(import.meta.dir, "../..");
const ARGUS_PROGRAM = join(REPOSITORY_ROOT, "node_modules/.bin/argus");
const ARGUS_DIRECTORY = join(REPOSITORY_ROOT, ".argus");
const CONFIG_PATH = join(ARGUS_DIRECTORY, "config.json");
const PLAN_ARGS = ["run", "--dry-run"];
const MODEL_VARIABLE_PREFIXES = ["CLOUDFLARE_", "TYPESAFE_", "CLEF_"];
const REPOSITORY_PLAN_TIMEOUT_MS = 180_000;
const MIN_REQUEST_BYTES = 200_000;
const PROBE_NAME = "ari-probe";
const IGNORED_STATE = ["cache", "reports", "reviews", "verifications"].map((name) => `.argus/${name}/${PROBE_NAME}`);
const EXPECTED_GROUPS: Record<string, { context: string; ids: string[] }> = {
  changes: {
    context: "references",
    ids: [
      "fix-needs-regression-test",
      "test-weakening",
      "public-surface-change",
      "fail-open-regression",
      "change-regression",
    ],
  },
  classes: { context: "references", ids: ["architecture-ownership", "blood-illegal-states", "blood-effect-boundary"] },
  files: {
    context: "target",
    ids: [
      "json-stdout-discipline",
      "prompt-guard",
      "command-help",
      "runtime-validation",
      "exit-ownership",
      "subprocess-result",
      "no-comments",
      "file-size",
      "test-fixture-cleanup",
      "test-env-isolation",
      "test-network-isolation",
    ],
  },
  methods: {
    context: "class",
    ids: [
      "exit-error-context",
      "magic-literals",
      "early-return",
      "naming-accuracy",
      "blood-hidden-failure",
      "blood-swallowed-variant",
      "blood-trap-on-input",
      "blood-closure-services",
      "blood-cleanup-on-failure",
      "blood-error-context",
      "blood-ownership-verbs",
      "blood-repeated-work",
    ],
  },
  tests: {
    context: "references",
    ids: ["public-boundary", "timing-dependence", "test-meaningfulness", "test-promises", "blood-test-isolation"],
  },
};
const EXPECTED_QUESTION_COUNT = 36;
const BLOOD_QUESTION_PREFIX = "blood-";
const BLOOD_EXTENSION = ".blood";
const COMMENT_PRESET_IDS = ["contract-explanations", "comment-contradictions", "comment-accuracy", "test-quality"];
const REQUIRED_EXCLUDES = [
  "**/.claude/**",
  "**/.ari/**",
  "**/.sisyphus/**",
  "**/node_modules/**",
  "**/dist/**",
  "**/fixtures/**",
];
const FIXTURE_FILES: Record<string, string> = {
  "atlas/src/greet.blood": `namespace demo

pub fn greet(name: str) -> str { "Hello, $name" }
`,
  "packages/demo/src/commands/greet.ts": `import { Greeter } from "../services/Greeter";

export function greetCommand(name: string): string {
  return new Greeter("Hello").greet(name);
}
`,
  "packages/demo/src/services/Greeter.ts": `export class Greeter {
  constructor(private readonly prefix: string) {}

  greet(name: string): string {
    return \`\${this.prefix}, \${name}\`;
  }

  shout(name: string): string {
    return this.greet(name).toUpperCase();
  }
}
`,
  "packages/demo/tests/greeter.test.ts": `import { expect, test } from "bun:test";
import { Greeter } from "../src/services/Greeter";

test("greets by name", () => {
  expect(new Greeter("Hello").greet("Ada")).toBe("Hello, Ada");
});
`,
};
const FIXTURE_CHANGES: Record<string, (source: string) => string> = {
  "packages/demo/src/services/Greeter.ts": (source) => source.replace("toUpperCase()", "toLocaleUpperCase()"),
  "packages/demo/tests/greeter.test.ts": (source) =>
    `${source}\ntest("shouts", () => {\n  expect(new Greeter("Hi").shout("Ada")).toBe("HI, ADA");\n});\n`,
};

const config = JSON.parse(readFileSync(CONFIG_PATH, "utf8")) as ArgusConfig;
let fixture: string;

beforeEach(() => {
  fixture = mkdtempSync(join(tmpdir(), "r5n-argus-config-"));
});

afterEach(() => {
  rmSync(fixture, { force: true, recursive: true });
});

function offlineEnv(): Record<string, string | undefined> {
  return Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !MODEL_VARIABLE_PREFIXES.some((prefix) => name.startsWith(prefix))),
  );
}

async function plan(cwd: string, configPath: string) {
  return await runProcess([ARGUS_PROGRAM, ...PLAN_ARGS, "--config", configPath, "--base", "HEAD", "--json"], {
    cwd,
    env: offlineEnv(),
  });
}

function writeFixtureFile(path: string, content: string): void {
  const absolute = join(fixture, path);
  mkdirSync(dirname(absolute), { recursive: true });
  writeFileSync(absolute, content);
}

function directoryContents(directory: string): Record<string, string> {
  if (!existsSync(directory)) return {};
  const entries = readdirSync(directory, { recursive: true, encoding: "utf8" }).sort();
  return Object.fromEntries(
    entries
      .filter((entry) => statSync(join(directory, entry)).isFile())
      .map((entry) => [
        entry,
        new Bun.CryptoHasher("sha256").update(readFileSync(join(directory, entry))).digest("hex"),
      ]),
  );
}

function questionIds(): string[] {
  return Object.values(config.questions).flatMap((questions) => questions.map((question) => question.id));
}

describe("the committed argus config", () => {
  test("reviews TypeScript and Blood from the repository root and keeps tool state, dependencies and fixtures out", () => {
    expect(config.root).toBe("..");
    expect(config.include).toEqual(["**/*.ts", "**/*.tsx", "**/*.blood"]);
    for (const pattern of REQUIRED_EXCLUDES) expect(config.exclude).toContain(pattern);
    expect(config.maxRequestBytes).toBeGreaterThanOrEqual(MIN_REQUEST_BYTES);
  });

  test("asks exactly the repository's questions, each group in a single context mode", () => {
    const groups = Object.fromEntries(Object.entries(config.questions).filter(([, questions]) => questions.length > 0));
    expect(Object.keys(groups).sort()).toEqual(Object.keys(EXPECTED_GROUPS).sort());
    for (const [group, expected] of Object.entries(EXPECTED_GROUPS)) {
      const questions = groups[group] ?? [];
      expect(questions.map((question) => question.id).sort(), group).toEqual([...expected.ids].sort());
      expect([...new Set(questions.map((question) => question.context))], group).toEqual([expected.context]);
    }
    expect(questionIds()).toHaveLength(EXPECTED_QUESTION_COUNT);
  });

  test("names the files of every question, so that no TypeScript rule reaches Blood by accident", () => {
    const questions = Object.values(config.questions).flat();
    expect(questions.filter(({ include }) => !include?.length).map(({ id }) => id)).toEqual([]);
    for (const { id, include = [] } of questions.filter(({ id }) => id.startsWith(BLOOD_QUESTION_PREFIX))) {
      for (const pattern of include) expect(pattern, id).toEndWith(BLOOD_EXTENSION);
    }
  });

  test("brings back no comment preset and never flags a missing explanation", () => {
    const questions = Object.values(config.questions).flat();
    for (const id of COMMENT_PRESET_IDS) expect(questionIds()).not.toContain(id);
    expect(questions.filter((question) => question.flag?.includes("needs_explanation")).map(({ id }) => id)).toEqual(
      [],
    );
  });
});

describe("planning with the committed config", () => {
  test("loads in a repository laid out like this one and plans every question that the pinned argus can ask, without a model", async () => {
    writeFixtureFile(".argus/config.json", readFileSync(CONFIG_PATH, "utf8"));
    for (const [path, content] of Object.entries(FIXTURE_FILES)) writeFixtureFile(path, content);
    await initCommittedRepository(fixture);
    for (const [path, change] of Object.entries(FIXTURE_CHANGES)) {
      writeFixtureFile(path, change(readFileSync(join(fixture, path), "utf8")));
    }

    const result = await plan(fixture, join(fixture, ".argus/config.json"));

    expect(result.exitCode, result.stderr).toBe(0);
    const report = JSON.parse(result.stdout) as PlanReport;
    expect(report.summary.blocked).toBe(0);
    expect(report.summary.checked).toBe(0);
    const planned = new Set(report.results.map((entry) => entry.question));
    const unplanned = questionIds().filter((id) => !planned.has(id));
    expect(unplanned.filter((id) => !id.startsWith(BLOOD_QUESTION_PREFIX))).toEqual([]);
  });

  test(
    "plans this repository with nothing blocked and leaves the argus directory unchanged",
    async () => {
      const before = directoryContents(ARGUS_DIRECTORY);

      const result = await plan(REPOSITORY_ROOT, CONFIG_PATH);

      expect(result.exitCode, result.stderr).toBe(0);
      expect((JSON.parse(result.stdout) as PlanReport).summary.blocked).toBe(0);
      expect(directoryContents(ARGUS_DIRECTORY)).toEqual(before);
    },
    REPOSITORY_PLAN_TIMEOUT_MS,
  );
});

describe("argus state and git", () => {
  const isolatedGit = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" };

  test("ignores the state argus writes beside the config", async () => {
    const probes = [...IGNORED_STATE, `.argus/${PROBE_NAME}`];

    const result = await runProcess(["git", "check-ignore", "--no-index", "--", ...probes], {
      cwd: REPOSITORY_ROOT,
      env: isolatedGit,
    });

    expect(result.exitCode, result.stderr).toBe(0);
    expect(result.stdout.trim().split("\n").sort()).toEqual([...probes].sort());
  });

  test("keeps the config itself tracked", async () => {
    const result = await runProcess(["git", "check-ignore", "--no-index", "--", ".argus/config.json"], {
      cwd: REPOSITORY_ROOT,
      env: isolatedGit,
    });

    expect(result.stderr).toBe("");
    expect(result.stdout).toBe("");
    expect(result.exitCode).toBe(1);
  });
});
