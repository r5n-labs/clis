import { compareStrings } from "./compare";
import { joinFrontMatter, normaliseLineEndings, splitFrontMatter, yamlList, yamlString } from "./front-matter";
import { shownGlob, writtenFileGlobProblem } from "./glob";
import { sha256Hex } from "./hash";
import { stableLine } from "./json";
import { labelProblems, PRIORITIES, type Priority } from "./priority";
import type { AriConfig, CheckExpectation, CheckSelection, CheckSpec, Contract, Criterion, Gate, Pack } from "./types";
import {
  childPath,
  readEnum,
  readList,
  readMap,
  readObject,
  readOptionalYaml,
  readPositiveInteger,
  readPositiveNumber,
  readRequired,
  readString,
  readStringList,
  ValidationError,
  withValidation,
} from "./validate";

const DEFAULT_ATTEMPT_BUDGET = 3;

const CRITERIA_EXEMPT_PACK = "spike";
const CHECK_NAME_PATTERN = /^[A-Za-z][A-Za-z0-9._-]*$/;
const CHECK_EXPECTATIONS: readonly CheckExpectation[] = ["pass", "fail", "regression"];
const SELECTION_NEEDS: Record<CheckSelection, string> = {
  all: "check",
  criteria: "check bound to a criterion",
  "expect:fail": "check with expect: fail",
  "expect:pass": "check with expect: pass",
  "expect:regression": "check with expect: regression",
};
const CONTRACT_KEYS = [
  "title",
  "pack",
  "priority",
  "labels",
  "scope",
  "lock",
  "depends",
  "criteria",
  "checks",
  "invariants",
  "budget",
];
const DONE_AMENDABLE: ReadonlySet<string> = new Set(["checks", "invariants", "criteria"]);
const TEMPLATE_CRITERION_ID = "AC-1";
const TEMPLATE_BODY = "Describe the change, its constraints and how a reviewer can verify it.";

type ContractDefaults = Pick<AriConfig, "pack" | "checkTimeoutSeconds">;
export type TemplateExtras = { priority?: Priority; labels?: readonly string[] };

export function parseContract(id: string, text: string, config: ContractDefaults): Contract {
  return withValidation(`contract "${id}"`, `Fix the front matter of .ari/tasks/${id}.md`, () =>
    readContract(id, text, config),
  );
}

export function hashContract(text: string): string {
  return sha256Hex(normaliseLineEndings(text));
}

export function contractTemplate(title: string, pack: string, extras: TemplateExtras = {}): string {
  const criteria =
    pack === CRITERIA_EXEMPT_PACK
      ? ["criteria: []"]
      : ["criteria:", `  - id: ${yamlString(TEMPLATE_CRITERION_ID)}`, '    text: ""', "    checks: []"];
  const fields = [
    `title: ${yamlString(title)}`,
    `pack: ${yamlString(pack)}`,
    ...(extras.priority === undefined ? [] : [`priority: ${yamlString(extras.priority)}`]),
    ...(extras.labels === undefined ? [] : [`labels: ${yamlList(extras.labels)}`]),
    "scope: []",
    "lock: []",
    "depends: []",
    ...criteria,
    "checks: {}",
    "invariants: []",
    "budget:",
    `  attempts: ${DEFAULT_ATTEMPT_BUDGET}`,
  ];
  return joinFrontMatter(fields, `${TEMPLATE_BODY}\n`);
}

export function contractProblems(contract: Contract, packs: readonly Pack[]): string[] {
  const pack = packs.find((candidate) => candidate.name === contract.pack);
  const criteria = [...criteriaRequirementProblems(contract), ...criteriaProblems(contract)];
  return [
    ...titleProblems(contract),
    ...packProblems(contract, pack, packs, criteria.length > 0),
    ...globProblems("scope", contract.scope, true),
    ...globProblems("lock", contract.lock, false),
    ...dependencyProblems(contract),
    ...labelProblems(contract.labels ?? []),
    ...criteria,
    ...checkProblems(contract),
    ...invariantProblems(contract),
  ];
}

export function amendableProblems(contract: Contract, packs: readonly Pack[]): string[] {
  const pack = packs.find((candidate) => candidate.name === contract.pack);
  const criteria = [...criteriaRequirementProblems(contract), ...criteriaProblems(contract)];
  return [
    ...packProblems(contract, pack, packs, criteria.length > 0),
    ...criteria,
    ...checkProblems(contract),
    ...invariantProblems(contract),
  ];
}

export function doneChangeFields(before: Contract, after: Contract): string[] {
  const then: Record<string, unknown> = before;
  const now: Record<string, unknown> = after;
  return [...new Set([...Object.keys(then), ...Object.keys(now)])]
    .filter((field) => !DONE_AMENDABLE.has(field) && stableLine(then[field]) !== stableLine(now[field]))
    .sort(compareStrings);
}

export function selectChecks(contract: Contract, select: CheckSelection): CheckSpec[] {
  switch (select) {
    case "all":
      return contract.checks;
    case "criteria": {
      const bound = new Set(contract.criteria.flatMap((criterion) => criterion.checks));
      return contract.checks.filter((check) => bound.has(check.name));
    }
    case "expect:pass":
      return checksExpecting(contract, "pass");
    case "expect:fail":
      return checksExpecting(contract, "fail");
    case "expect:regression":
      return checksExpecting(contract, "regression");
  }
}

function checksExpecting(contract: Contract, expectation: CheckExpectation): CheckSpec[] {
  return contract.checks.filter((check) => check.expect === expectation);
}

export function criteriaProblems(contract: Contract): string[] {
  const names = new Set(contract.checks.map((check) => check.name));
  return contract.criteria.flatMap((criterion) => {
    if (criterion.checks.length === 0) return [`criterion ${criterion.id} must name at least one check`];
    return criterion.checks
      .filter((name) => !names.has(name))
      .map((name) => `criterion ${criterion.id} names unknown check "${name}"`);
  });
}

function readContract(id: string, text: string, config: ContractDefaults): Contract {
  const { body, data } = splitFrontMatter(text);
  const raw = readObject(data, "front matter", CONTRACT_KEYS);
  const priority = readOptionalYaml(raw.priority, undefined, (field) => readEnum(PRIORITIES, field, "priority"));
  const labels = readOptionalYaml(raw.labels, undefined, (field) => readStringList(field, "labels"));
  return {
    body: body.trim(),
    budget: readOptionalYaml(raw.budget, { attempts: DEFAULT_ATTEMPT_BUDGET }, readBudget),
    checks: readOptionalYaml(raw.checks, [], (field) => readChecks(field, config.checkTimeoutSeconds)),
    criteria: readOptionalYaml(raw.criteria, [], (field) => readList(field, "criteria", readCriterion)),
    depends: readOptionalYaml(raw.depends, [], (field) => readStringList(field, "depends")),
    id,
    invariants: readOptionalYaml(raw.invariants, [], (field) => readStringList(field, "invariants")),
    ...(labels === undefined ? {} : { labels }),
    lock: readOptionalYaml(raw.lock, [], (field) => readStringList(field, "lock")),
    pack: readOptionalYaml(raw.pack, config.pack, (field) => readString(field, "pack")),
    ...(priority === undefined ? {} : { priority }),
    scope: readRequired(raw.scope, "scope", readStringList),
    title: readRequired(raw.title, "title", readString),
  };
}

function readBudget(value: unknown): Contract["budget"] {
  const raw = readObject(value, "budget", ["attempts"]);
  return {
    attempts: readOptionalYaml(raw.attempts, DEFAULT_ATTEMPT_BUDGET, (field) =>
      readPositiveInteger(field, "budget.attempts"),
    ),
  };
}

function readCriterion(value: unknown, path: string): Criterion {
  const raw = readObject(value, path, ["id", "text", "checks"]);
  return {
    checks: readOptionalYaml(raw.checks, [], (field) => readStringList(field, childPath(path, "checks"))),
    id: readRequired(raw.id, childPath(path, "id"), readString),
    text: readRequired(raw.text, childPath(path, "text"), readString),
  };
}

function readChecks(value: unknown, defaultTimeoutSeconds: number): CheckSpec[] {
  return readMap(value, "checks", (item, path, name) => {
    if (!CHECK_NAME_PATTERN.test(name)) {
      throw new ValidationError(`${path} must be named with a letter followed by letters, digits, ".", "_" or "-"`);
    }
    const raw = readObject(item, path, ["run", "expect", "timeout"]);
    return {
      expect: readOptionalYaml(raw.expect, "pass", (field) =>
        readEnum(CHECK_EXPECTATIONS, field, childPath(path, "expect")),
      ),
      name,
      run: readRequired(raw.run, childPath(path, "run"), readString),
      timeoutSeconds: readOptionalYaml(raw.timeout, defaultTimeoutSeconds, (field) =>
        readPositiveNumber(field, childPath(path, "timeout")),
      ),
    };
  }).map(([, check]) => check);
}

function titleProblems(contract: Contract): string[] {
  return contract.title.trim().length === 0 ? ["title must not be empty"] : [];
}

function packProblems(
  contract: Contract,
  pack: Pack | undefined,
  packs: readonly Pack[],
  incompleteCriteria: boolean,
): string[] {
  if (!pack) {
    const names = packs.map((candidate) => candidate.name).join(", ");
    return [`pack "${contract.pack}" is not a built-in or project pack (available: ${names})`];
  }
  const selections = new Set(pack.stages.flatMap((stage) => stage.gates.flatMap(selectionOf)));
  return [...selections]
    .filter((selection) => !incompleteCriteria || (selection !== "all" && selection !== "criteria"))
    .filter((selection) => selectChecks(contract, selection).length === 0)
    .map((selection) => `pack "${pack.name}" needs at least one ${SELECTION_NEEDS[selection]}`);
}

function selectionOf(gate: Gate): CheckSelection[] {
  if (gate.kind === "regression") return ["expect:regression"];
  return gate.kind === "checks" ? [gate.select] : [];
}

function globProblems(field: string, globs: readonly string[], requireOne: boolean): string[] {
  const empty = requireOne && globs.length === 0 ? [`${field} must list at least one glob`] : [];
  const invalid = globs.flatMap((glob) => {
    const problem = writtenFileGlobProblem(glob);
    return problem === null ? [] : [`${field} glob ${shownGlob(glob)} ${problem}`];
  });
  return [...empty, ...invalid];
}

function dependencyProblems(contract: Contract): string[] {
  return contract.depends.flatMap((dependency) => {
    if (dependency.trim().length === 0) return ["depends must not contain an empty task id"];
    return dependency === contract.id ? [`depends must not name the task itself ("${contract.id}")`] : [];
  });
}

function criteriaRequirementProblems(contract: Contract): string[] {
  const required = contract.pack !== CRITERIA_EXEMPT_PACK && contract.criteria.length === 0;
  const missing = required ? [`criteria must list at least one criterion for pack "${contract.pack}"`] : [];
  const ids = contract.criteria.map((criterion) => criterion.id);
  const shape = contract.criteria.flatMap((criterion, index) => {
    if (criterion.id.trim().length === 0) return [`criteria[${index}] must have an id`];
    const repeated = ids.indexOf(criterion.id) < index ? [`criterion id "${criterion.id}" is used more than once`] : [];
    const blank = criterion.text.trim().length === 0 ? [`criterion ${criterion.id} must have text`] : [];
    return [...repeated, ...blank];
  });
  return [...missing, ...shape];
}

function checkProblems(contract: Contract): string[] {
  return contract.checks
    .filter((check) => check.run.trim().length === 0)
    .map((check) => `check ${check.name} must have a run command`);
}

function invariantProblems(contract: Contract): string[] {
  return contract.invariants.some((invariant) => invariant.trim().length === 0)
    ? ["invariants must not contain an empty command"]
    : [];
}
