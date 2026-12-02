import { describe, expect, test } from "bun:test";
import { DEFAULT_CONFIG } from "../../src/domain/config";
import {
  contractProblems,
  contractTemplate,
  criteriaProblems,
  hashContract,
  parseContract,
} from "../../src/domain/contract";
import { availablePacks, BUILTIN_PACKS } from "../../src/domain/packs";
import type { Contract, Pack } from "../../src/domain/types";
import { exitFrom } from "../helpers/errors";

const DESIGN_EXAMPLE = `---
title: Add profile inheritance
pack: tdd
scope:
  - packages/atlas/src/profiles/**
lock:
  - packages/atlas/src/profiles/inheritance.test.ts
depends: []
criteria:
  - id: AC-1
    text: A child profile's values override its parent's
    checks: [inheritance]
checks:
  inheritance:
    run: bun test packages/atlas/src/profiles/inheritance.test.ts
    expect: pass
    timeout: 120
invariants:
  - bun check
budget:
  attempts: 3
---
Profiles may declare \`extends\`. Merge the parent environment before the child.
`;

function contract(frontMatter: string, body = ""): string {
  return `---\n${frontMatter}\n---\n${body}`;
}

function valid(overrides: Partial<Contract> = {}): Contract {
  return {
    body: "",
    budget: { attempts: 3 },
    checks: [{ expect: "pass", name: "unit", run: "bun test", timeoutSeconds: 300 }],
    criteria: [{ checks: ["unit"], id: "AC-1", text: "Works" }],
    depends: [],
    id: "task",
    invariants: [],
    lock: [],
    pack: "basic",
    scope: ["src/**"],
    title: "Task",
    ...overrides,
  };
}

const PACKS = availablePacks([]);

describe("parseContract", () => {
  test("parses the design's example contract", () => {
    expect(parseContract("add-profile-inheritance", DESIGN_EXAMPLE, DEFAULT_CONFIG)).toEqual({
      body: "Profiles may declare `extends`. Merge the parent environment before the child.",
      budget: { attempts: 3 },
      checks: [
        {
          expect: "pass",
          name: "inheritance",
          run: "bun test packages/atlas/src/profiles/inheritance.test.ts",
          timeoutSeconds: 120,
        },
      ],
      criteria: [{ checks: ["inheritance"], id: "AC-1", text: "A child profile's values override its parent's" }],
      depends: [],
      id: "add-profile-inheritance",
      invariants: ["bun check"],
      lock: ["packages/atlas/src/profiles/inheritance.test.ts"],
      pack: "tdd",
      scope: ["packages/atlas/src/profiles/**"],
      title: "Add profile inheritance",
    });
  });

  test("applies defaults from the config and the design", () => {
    const text = contract("title: Minimal\nscope: [src/**]\nlock:\nchecks:\n  unit:\n    run: bun test");
    const parsed = parseContract("minimal", text, { ...DEFAULT_CONFIG, checkTimeoutSeconds: 45, pack: "refactor" });

    expect(parsed).toMatchObject({
      budget: { attempts: 3 },
      checks: [{ expect: "pass", name: "unit", run: "bun test", timeoutSeconds: 45 }],
      criteria: [],
      depends: [],
      invariants: [],
      lock: [],
      pack: "refactor",
    });
  });

  test("keeps checks in contract order", () => {
    const text = contract("title: T\nscope: [a]\nchecks:\n  zeta: {run: z}\n  alpha: {run: a}\n  mid-1: {run: m}");

    expect(parseContract("t", text, DEFAULT_CONFIG).checks.map((check) => check.name)).toEqual([
      "zeta",
      "alpha",
      "mid-1",
    ]);
  });

  test("accepts repeated words that are values, list items or separate mappings", () => {
    const frontMatter = `title: T
scope: [a]
criteria:
  - id: A
    text: "The output is
      run: one
      run: two"
    checks: [first]
  - id: B
    text:
      |
      run: one
      run: two
    checks: [second]
checks:
  first:
    run: |
      echo run: one
      run: two
      run: three
  second:
    run: x # run: y
  third: &shared {run: "{run: 1, run: 2}", expect: pass}
invariants:
  - |
    run: one
    run: two
`;

    expect(parseContract("t", contract(frontMatter), DEFAULT_CONFIG)).toMatchObject({
      checks: [
        { name: "first", run: "echo run: one\nrun: two\nrun: three\n" },
        { name: "second", run: "x" },
        { name: "third", run: "{run: 1, run: 2}" },
      ],
      criteria: [
        { id: "A", text: "The output is run: one run: two" },
        { id: "B", text: "run: one\nrun: two\n" },
      ],
      invariants: ["run: one\nrun: two\n"],
    });
  });

  test("accepts CRLF line endings and a byte order mark", () => {
    const text = `﻿${DESIGN_EXAMPLE.replaceAll("\n", "\r\n")}`;

    expect(parseContract("add-profile-inheritance", text, DEFAULT_CONFIG)).toEqual(
      parseContract("add-profile-inheritance", DESIGN_EXAMPLE, DEFAULT_CONFIG),
    );
  });

  test.each([
    ["title: T\nscope: []", 'the file must start with a "---" line', "no front matter"],
    ["---\ntitle: T\nscope: []", 'the front matter has no closing "---" line', "an unclosed block"],
    [contract("title: [unclosed\nscope: []"), "the front matter is not valid YAML", "invalid YAML"],
    [contract("- a list"), "front matter must be an object", "a list"],
    [contract("scope: [a]"), "title is required", "a missing title"],
    [contract("title: T"), "scope is required", "a missing scope"],
    [contract("title: T\nscope: [a]\nscopes: [b]"), 'front matter has unknown key "scopes"', "a misspelt key"],
    [contract("title: T\nscope: a/**"), "scope must be a list", "a scalar scope"],
    [
      contract("title: T\nscope: [a]\nchecks:\n  unit: {run: x, expect: maybe}"),
      "checks.unit.expect must be one of pass, fail, regression",
      "an unknown expectation",
    ],
    [
      contract("title: T\nscope: [a]\nchecks:\n  unit: {run: x, timeout: 0}"),
      "checks.unit.timeout must be a positive number",
      "a zero timeout",
    ],
    [
      contract("title: T\nscope: [a]\nchecks:\n  unit: {expect: pass}"),
      "checks.unit.run is required",
      "a check without run",
    ],
    [
      contract('title: T\nscope: [a]\nchecks:\n  "1": {run: x}'),
      'checks["1"] must be named with a letter',
      "a numeric check name",
    ],
    [
      contract("title: T\nscope: [a]\nbudget: {attempts: 0}"),
      "budget.attempts must be a positive integer",
      "a zero budget",
    ],
    [contract("title: T\nscope: [a]\ncriteria: [AC-1]"), "criteria[0] must be an object", "a bare criterion"],
    [contract("scope: [a]\ntitle: T\nscope:\n  - b"), 'the front matter defines "scope" twice', "a second scope"],
    [
      contract("title: T\nscope: [a]\nchecks:\n  unit:\n    run: x\n  unit:\n    run: 'true'"),
      'the front matter defines "unit" twice',
      "a second check of the same name",
    ],
    [
      contract('title: T\nscope: [a]\ncriteria:\n- id: A\n  text: t\n  "text": u'),
      'the front matter defines "text" twice',
      "a repeated key in a list item",
    ],
    [
      contract('title: T\nscope: [a]\n"sc\\u006fpe": [b]'),
      'the front matter defines "scope" twice',
      "a second scope with an escaped key",
    ],
    [
      contract("title: T\nscope: [a]\nchecks:\n  unit: {run: x,\n    # 'y\n    run: 'true'}"),
      'the front matter defines "run" twice',
      "a repeated key in a flow mapping over several lines",
    ],
    [
      contract('{"title": "T", "scope": ["a"], "scope": ["b"]}'),
      'the front matter defines "scope" twice',
      "a second scope in front matter written as JSON",
    ],
    [
      contract("title: T\nscope: [a]\nchecks: &all\n  unit: {run: x}\n  unit: {run: 'true'}"),
      'the front matter defines "unit" twice',
      "a repeated key below an anchor",
    ],
    ...["? scope\n: [b]", "!!str scope: [b]", "&key scope: [b]", "[scope]: [b]"].map(
      (line): [string, string, string] => [
        contract(`title: T\nscope: [a]\n${line}`),
        'the front matter writes a key with a tag, an anchor, an alias, a "?" or a collection; use plain keys',
        `a second scope behind ${line.split("\n")[0]}`,
      ],
    ),
  ])("rejects %j (%s)", (text, message) => {
    const error = exitFrom(() => parseContract("task", text, DEFAULT_CONFIG));

    expect(error.message).toStartWith(`Invalid contract "task": ${message}`);
    expect(error.hint).toBe("Fix the front matter of .ari/tasks/task.md");
  });
});

describe("contractTemplate", () => {
  test("parses back with the given title and pack", () => {
    const title = 'Fix "quoted" titles: with # and\nnewlines';
    const parsed = parseContract("fix", contractTemplate(title, "tdd"), DEFAULT_CONFIG);

    expect(parsed.title).toBe(title);
    expect(parsed.pack).toBe("tdd");
    expect(parsed.budget).toEqual({ attempts: 3 });
  });

  test("leaves placeholders that block readiness until they are filled", () => {
    const parsed = parseContract("fix", contractTemplate("Fix it", "basic"), DEFAULT_CONFIG);

    expect(contractProblems(parsed, PACKS)).toEqual([
      "scope must list at least one glob",
      "criterion AC-1 must have text",
      "criterion AC-1 must name at least one check",
    ]);
  });

  test("leaves only the scope placeholder for a spike", () => {
    const parsed = parseContract("explore", contractTemplate("Explore it", "spike"), DEFAULT_CONFIG);

    expect(contractProblems(parsed, PACKS)).toEqual(["scope must list at least one glob"]);
  });
});

describe("contractProblems", () => {
  test("accepts a complete contract", () => {
    expect(contractProblems(valid(), PACKS)).toEqual([]);
  });

  test.each<[string, Partial<Contract>, string[]]>([
    ["a blank title", { title: " " }, ["title must not be empty"]],
    [
      "an unknown pack",
      { pack: "waterfall" },
      [
        'pack "waterfall" is not a built-in or project pack (available: basic, sdlc, tdd, bugfix, spec-driven, refactor, spike, feature)',
      ],
    ],
    ["an empty scope", { scope: [] }, ["scope must list at least one glob"]],
    [
      "an absolute scope glob",
      { scope: ["/src/**"] },
      ['scope glob "/src/**" must be relative to the repository root'],
    ],
    [
      "a scope glob that names a directory instead of its files",
      { scope: ["src/"] },
      ['scope glob "src/" ends with /, so it matches no file; use a pattern such as dir/**'],
    ],
    [
      "a lock glob with an empty path segment",
      { lock: ["src//app.ts"] },
      ['lock glob "src//app.ts" has an empty path segment, so it matches no file'],
    ],
    ["an unbalanced lock glob", { lock: ["src/[ab.ts"] }, ['lock glob "src/[ab.ts" has an unclosed [']],
    ["a self dependency", { depends: ["task"] }, ['depends must not name the task itself ("task")']],
    ["no criteria outside a spike", { criteria: [] }, ['criteria must list at least one criterion for pack "basic"']],
    [
      "duplicate criterion ids",
      {
        criteria: [
          { checks: ["unit"], id: "AC-1", text: "One" },
          { checks: ["unit"], id: "AC-1", text: "Two" },
        ],
      },
      ['criterion id "AC-1" is used more than once'],
    ],
    [
      "a criterion without an id",
      { criteria: [{ checks: ["unit"], id: " ", text: "" }] },
      ["criteria[0] must have an id"],
    ],
    [
      "a criterion naming an unknown check",
      { criteria: [{ checks: ["unit", "e2e"], id: "AC-1", text: "Works" }] },
      ['criterion AC-1 names unknown check "e2e"'],
    ],
    [
      "a check without a command",
      { checks: [{ expect: "pass", name: "unit", run: " ", timeoutSeconds: 1 }] },
      ["check unit must have a run command"],
    ],
    ["an empty invariant", { invariants: ["bun check", ""] }, ["invariants must not contain an empty command"]],
    [
      "a bugfix without a regression check",
      { pack: "bugfix" },
      ['pack "bugfix" needs at least one check with expect: regression'],
    ],
  ])("reports %s", (_case, overrides, problems) => {
    expect(contractProblems(valid(overrides), PACKS)).toEqual(problems);
  });

  test("exempts spikes from criteria but still checks the ones they declare", () => {
    expect(contractProblems(valid({ checks: [], criteria: [], pack: "spike" }), PACKS)).toEqual([]);
    expect(
      contractProblems(
        valid({ checks: [], criteria: [{ checks: [], id: "Q-1", text: "Why?" }], pack: "spike" }),
        PACKS,
      ),
    ).toEqual(["criterion Q-1 must name at least one check"]);
  });

  test("accepts a bugfix contract with a regression check", () => {
    const checks = [{ expect: "regression" as const, name: "unit", run: "bun test", timeoutSeconds: 1 }];

    expect(contractProblems(valid({ checks, pack: "bugfix" }), PACKS)).toEqual([]);
  });

  test("recognises project packs and their regression gates", () => {
    const hotfix: Pack = {
      description: "",
      name: "hotfix",
      stages: [{ gates: [{ kind: "regression" }], instruction: "Fix it.", name: "fix" }],
    };
    const packs = availablePacks([hotfix]);

    expect(contractProblems(valid({ pack: "hotfix" }), packs)).toEqual([
      'pack "hotfix" needs at least one check with expect: regression',
    ]);
    expect(contractProblems(valid({ pack: "hotfix" }), BUILTIN_PACKS)).toEqual([
      'pack "hotfix" is not a built-in or project pack (available: basic, sdlc, tdd, bugfix, spec-driven, refactor, spike, feature)',
    ]);
  });

  test("rejects a contract that a stage of its project pack could never check", () => {
    const prove: Pack = {
      description: "",
      name: "prove",
      stages: [
        {
          gates: [
            { expect: "fail", kind: "checks", select: "expect:fail" },
            { expect: "pass", kind: "checks", select: "all" },
          ],
          instruction: "Prove it.",
          name: "prove",
        },
      ],
    };

    expect(contractProblems(valid({ pack: "prove" }), availablePacks([prove]))).toEqual([
      'pack "prove" needs at least one check with expect: fail',
    ]);
  });
});

describe("criteriaProblems", () => {
  test("enforces the criteria gate only", () => {
    const gateOnly = valid({ criteria: [{ checks: [], id: "AC-1", text: "" }], title: "" });

    expect(criteriaProblems(gateOnly)).toEqual(["criterion AC-1 must name at least one check"]);
  });
});

describe("hashContract", () => {
  test("is the SHA-256 hex digest of the text", () => {
    expect(hashContract("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    expect(hashContract("abc\n")).not.toBe(hashContract("abc"));
  });

  test("ignores a byte order mark and the line ending style, like the parser", () => {
    const text = "---\ntitle: T\nscope: [src/**]\n---\nBody\n";
    const windows = `\uFEFF${text.replaceAll("\n", "\r\n")}`;

    expect(parseContract("t", windows, DEFAULT_CONFIG)).toEqual(parseContract("t", text, DEFAULT_CONFIG));
    expect(hashContract(windows)).toBe(hashContract(text));
  });
});
