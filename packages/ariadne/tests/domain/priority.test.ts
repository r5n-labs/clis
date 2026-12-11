import { describe, expect, test } from "bun:test";
import { DEFAULT_CONFIG } from "../../src/domain/config";
import { contractProblems, contractTemplate, parseContract } from "../../src/domain/contract";
import { availablePacks } from "../../src/domain/packs";
import {
  effectivePriorities,
  labelProblems,
  labelsOf,
  MAX_LABEL_LENGTH,
  MAX_LABELS,
  PRIORITIES,
  priorityOf,
} from "../../src/domain/priority";
import { exitFrom } from "../helpers/errors";
import { domainTask } from "../helpers/priority";

const PACKS = availablePacks([]);
const BASE =
  'title: "Task"\npack: "basic"\nscope: ["src/**"]\ncriteria: [{ id: AC-1, text: Works, checks: [unit] }]\nchecks: { unit: { run: bun test } }';

function contract(extra = ""): string {
  return `---\n${BASE}${extra === "" ? "" : `\n${extra}`}\n---\n`;
}

function parsed(extra = "") {
  return parseContract("task", contract(extra), DEFAULT_CONFIG);
}

describe("priority and labels in the contract", () => {
  test("a contract without either key has neither field, and the helpers default to normal and none", () => {
    const plain = parsed();

    expect(Object.keys(plain)).not.toContain("priority");
    expect(Object.keys(plain)).not.toContain("labels");
    expect(priorityOf(plain)).toBe("normal");
    expect(labelsOf(plain)).toEqual([]);
    expect(contractProblems(plain, PACKS)).toEqual([]);
  });

  test("a contract may declare each priority and a list of labels", () => {
    for (const level of PRIORITIES) {
      expect(parsed(`priority: ${level}`).priority).toBe(level);
    }
    const labelled = parsed('labels: ["ticket:tracker:ABC-123", "epic:login"]');
    expect(labelled.labels).toEqual(["ticket:tracker:ABC-123", "epic:login"]);
    expect(labelsOf(labelled)).toEqual(["ticket:tracker:ABC-123", "epic:login"]);
  });

  test("the parser refuses an unknown priority and labels that are not a list of strings", () => {
    expect(exitFrom(() => parsed("priority: urgent")).message).toContain("priority");
    expect(exitFrom(() => parsed("labels: ticket")).message).toContain("labels");
    expect(exitFrom(() => parsed("labels: [1, 2]")).message).toContain("labels");
  });

  test("the parser keeps a bad label readable and contractProblems reports it", () => {
    const tooMany = Array.from({ length: MAX_LABELS + 1 }, (_, index) => `l${index}`);
    const long = "x".repeat(MAX_LABEL_LENGTH + 1);
    const labels = ["a", "a", "", "has space", "has,comma", long, ...tooMany];

    const problems = contractProblems(parsed(`labels: ${JSON.stringify(labels)}`), PACKS);

    expect(problems).toEqual([
      `labels must list at most ${MAX_LABELS} labels, got ${labels.length}`,
      "labels must not contain an empty label",
      'labels must not repeat a label ("a")',
      'labels must not contain whitespace or a comma ("has space", "has,comma")',
      `labels must be at most ${MAX_LABEL_LENGTH} characters each (1 longer)`,
    ]);
  });

  test("labels at the limits have no problem", () => {
    const labels = Array.from({ length: MAX_LABELS }, (_, index) => `${index}`.padEnd(MAX_LABEL_LENGTH, "x"));

    expect(labelProblems(labels)).toEqual([]);
  });

  test("the template writes the keys only when given", () => {
    const plain = contractTemplate("Fix it", "basic");
    expect(plain).not.toContain("priority");
    expect(plain).not.toContain("labels");
    const marked = contractTemplate("Fix it", "basic", { labels: ["a:b", 'quote"d'], priority: "high" });
    expect(marked).toContain('priority: "high"\nlabels: ["a:b", "quote\\"d"]\n');
    const read = parseContract("fix", marked, DEFAULT_CONFIG);
    expect(read.priority).toBe("high");
    expect(read.labels).toEqual(["a:b", 'quote"d']);
  });
});

describe("effectivePriorities", () => {
  test("a task inherits the highest priority of its ready and draft dependents, directly or through each other", () => {
    const tasks = [
      domainTask("base", "ready", { contract: { priority: "low" } }),
      domainTask("middle", "draft", { depends: ["base"] }),
      domainTask("top", "ready", { contract: { priority: "critical" }, depends: ["middle"] }),
      domainTask("side", "ready", { contract: { priority: "high" }, depends: ["base"] }),
      domainTask("alone", "ready", { contract: { priority: "low" } }),
    ];
    const effective = effectivePriorities(tasks);

    expect(effective("base")).toBe("critical");
    expect(effective("middle")).toBe("critical");
    expect(effective("top")).toBe("critical");
    expect(effective("side")).toBe("high");
    expect(effective("alone")).toBe("low");
  });

  test("active, blocked and done dependents pass nothing on, neither their own priority nor their dependents'", () => {
    const tasks = [
      domainTask("base", "ready", { contract: { priority: "low" } }),
      domainTask("running", "active", { contract: { priority: "critical" }, depends: ["base"] }),
      domainTask("stuck", "blocked", { contract: { priority: "critical" }, depends: ["base"] }),
      domainTask("finished", "done", { contract: { priority: "critical" }, depends: ["base"] }),
      domainTask("behind", "ready", { contract: { priority: "critical" }, depends: ["running"] }),
    ];

    expect(effectivePriorities(tasks)("base")).toBe("low");
  });

  test("a cycle ends the walk, and unknown tasks contribute nothing", () => {
    const tasks = [
      domainTask("a", "ready", { depends: ["b"] }),
      domainTask("b", "ready", { depends: ["c", "ghost"] }),
      domainTask("c", "draft", { contract: { priority: "high" }, depends: ["a"] }),
      domainTask("d", "ready", { contract: { priority: "low" } }),
    ];
    const effective = effectivePriorities(tasks);

    expect(effective("a")).toBe("high");
    expect(effective("b")).toBe("high");
    expect(effective("c")).toBe("high");
    expect(effective("d")).toBe("low");
    expect(effective("unknown")).toBe("normal");
  });
});
