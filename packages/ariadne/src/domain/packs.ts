import { Exit } from "@r5n/cli-core";
import { compareStrings } from "./compare";
import { ACCEPTANCE_CRITERIA_SECTION, DESIGN_SECTIONS } from "./design";
import { deepFreeze } from "./freeze";
import { parseYaml } from "./front-matter";
import { sha256Hex } from "./hash";
import { stableStringify } from "./json";
import { headingKey } from "./markdown-sections";
import type { AriConfig, CheckSelection, Gate, GateKind, Pack, Stage } from "./types";
import {
  childPath,
  readBoolean,
  readEnum,
  readList,
  readName,
  readNonEmptyString,
  readNonNegativeInteger,
  readObject,
  readOptionalYaml,
  readString,
  type UnknownRecord,
  ValidationError,
  withValidation,
} from "./validate";

const DEFAULT_ARTIFACT_MIN_BYTES = 200;

const DESIGN_PATH = ".ari/designs/{id}.md";
const TASK_ID_PLACEHOLDER = /\{id\}/g;
const LINE_BREAK = /[\r\n]/;
const PACK_HINT = "Fix the pack file; see the packs section of the Ariadne design";
const CHECK_SELECTIONS: readonly CheckSelection[] = [
  "all",
  "criteria",
  "expect:pass",
  "expect:fail",
  "expect:regression",
];
const STAGE_EXPECTATIONS = ["pass", "fail"] as const;
const ARTIFACT_KEYS = ["kind", "path", "minBytes", "sections", "traceable"];
const DESIGN_INSTRUCTION =
  "The design in .ari/designs/{id}.md is the work item: fill in every section (list the knowledge entries you consulted by id under Context), make 'Acceptance criteria' list exactly the ids of the contract's criteria, then ask a human to approve it. Do not change code in this stage.";

type SimpleGateKind = Exclude<GateKind, "checks" | "artifact" | "command">;

const criteriaGate: Gate = { kind: "criteria" };
const invariantsGate: Gate = { kind: "invariants" };
const scopeGate: Gate = { kind: "scope" };
const lockedGate: Gate = { kind: "locked" };
const testsUnchangedGate: Gate = { kind: "tests-unchanged" };
const regressionGate: Gate = { kind: "regression" };
const approvalGate: Gate = { kind: "approval" };
const reviewGate: Gate = { kind: "review" };

function checksGate(select: CheckSelection, expect: "pass" | "fail"): Gate {
  return { expect, kind: "checks", select };
}

function artifactGate(path: string, design: { sections?: string[]; traceable?: boolean } = {}): Gate {
  return { kind: "artifact", minBytes: DEFAULT_ARTIFACT_MIN_BYTES, path, ...design };
}

export const BUILTIN_PACKS: readonly Pack[] = deepFreeze([
  {
    description: "Implement the contract and prove it with its checks",
    name: "basic",
    stages: [
      {
        gates: [criteriaGate, checksGate("criteria", "pass"), invariantsGate, scopeGate, lockedGate],
        instruction: "Implement the change inside the scope until every criterion's checks pass.",
        name: "implement",
      },
    ],
  },
  {
    description: "Approved design, implementation, then review",
    name: "sdlc",
    stages: [
      {
        gates: [artifactGate(".ari/designs/{id}.md"), approvalGate],
        instruction: "Write the design to .ari/designs/{id}.md, then ask a human to approve it.",
        name: "design",
      },
      {
        gates: [criteriaGate, checksGate("all", "pass"), invariantsGate, scopeGate, lockedGate],
        instruction: "Implement the approved design inside the scope until every check passes.",
        name: "implement",
      },
      {
        gates: [reviewGate, checksGate("all", "pass"), invariantsGate, scopeGate, lockedGate],
        instruction: "Get the change reviewed: run the review command or ask a human to approve it.",
        name: "review",
      },
    ],
  },
  {
    description: "Red, green, refactor with frozen tests",
    name: "tdd",
    stages: [
      {
        gates: [criteriaGate, checksGate("criteria", "fail"), scopeGate],
        instruction: "Write failing tests for every criterion. Do not implement the change yet.",
        name: "red",
      },
      {
        gates: [checksGate("all", "pass"), testsUnchangedGate, invariantsGate, scopeGate, lockedGate],
        instruction: "Make every check pass with the smallest change. Do not edit the tests.",
        name: "green",
      },
      {
        gates: [checksGate("all", "pass"), testsUnchangedGate, invariantsGate, scopeGate, lockedGate],
        instruction: "Improve the code while every check stays green. Do not edit the tests.",
        name: "refactor",
      },
    ],
  },
  {
    description: "Reproduce the bug with a regression check, then fix it",
    name: "bugfix",
    stages: [
      {
        gates: [checksGate("expect:regression", "fail"), scopeGate],
        instruction: "Write a regression check that fails because of the bug. Do not fix it yet.",
        name: "reproduce",
      },
      {
        gates: [regressionGate, checksGate("all", "pass"), invariantsGate, scopeGate, lockedGate],
        instruction: "Fix the bug so the regression check passes here and still fails on the base commit.",
        name: "fix",
      },
    ],
  },
  {
    description: "Approved specification, then implementation",
    name: "spec-driven",
    stages: [
      {
        gates: [criteriaGate, approvalGate],
        instruction:
          "Specify the criteria and their checks in the contract, then ask a person to run ari approve {id} --contract and to approve it.",
        name: "specify",
      },
      {
        gates: [checksGate("all", "pass"), invariantsGate, scopeGate, lockedGate],
        instruction: "Implement the approved specification inside the scope until every check passes.",
        name: "implement",
      },
    ],
  },
  {
    description: "Change the structure without changing behaviour",
    name: "refactor",
    stages: [
      {
        gates: [testsUnchangedGate, checksGate("all", "pass"), invariantsGate, scopeGate, lockedGate],
        instruction: "Restructure the code without changing behaviour. Keep the tests unchanged and every check green.",
        name: "refactor",
      },
    ],
  },
  {
    description: "Exploration that ends in written findings",
    name: "spike",
    stages: [
      {
        gates: [artifactGate(".ari/designs/{id}.md"), scopeGate, lockedGate],
        instruction: "Explore inside the scope and write the findings to .ari/designs/{id}.md.",
        name: "explore",
      },
    ],
  },
  {
    description: "Structured design traced to the criteria, approval, implementation, then review",
    name: "feature",
    stages: [
      {
        gates: [
          artifactGate(DESIGN_PATH, { sections: [...DESIGN_SECTIONS], traceable: true }),
          approvalGate,
          scopeGate,
        ],
        instruction: DESIGN_INSTRUCTION,
        name: "design",
      },
      {
        gates: [criteriaGate, checksGate("all", "pass"), invariantsGate, scopeGate, lockedGate],
        instruction: "Implement the approved design inside the scope until every check passes.",
        name: "implement",
      },
      {
        gates: [reviewGate, checksGate("all", "pass"), invariantsGate, scopeGate, lockedGate],
        instruction: "Get the change reviewed: run the review command or ask a human to approve it.",
        name: "review",
      },
    ],
  },
]);

const GATE_READERS: Record<GateKind, (raw: UnknownRecord, path: string) => Gate> = {
  approval: (raw, path) => simpleGate(raw, path, "approval"),
  artifact: readArtifactGate,
  checks: readChecksGate,
  command: (raw, path) => {
    const gate = readObject(raw, path, ["kind", "run"]);
    return { kind: "command", run: readNonEmptyString(gate.run, childPath(path, "run")) };
  },
  criteria: (raw, path) => simpleGate(raw, path, "criteria"),
  invariants: (raw, path) => simpleGate(raw, path, "invariants"),
  locked: (raw, path) => simpleGate(raw, path, "locked"),
  regression: (raw, path) => simpleGate(raw, path, "regression"),
  review: (raw, path) => simpleGate(raw, path, "review"),
  scope: (raw, path) => simpleGate(raw, path, "scope"),
  "tests-unchanged": (raw, path) => simpleGate(raw, path, "tests-unchanged"),
};

export const GATE_KINDS = Object.keys(GATE_READERS) as GateKind[];

export function parsePack(text: string, source = "pack"): Pack {
  return withValidation(source, PACK_HINT, () => readPack(parseYaml(text, "the pack file")));
}

export function availablePacks(projectPacks: readonly Pack[]): Pack[] {
  const projectByName = new Map(projectPacks.map((pack) => [pack.name, pack]));
  const builtins = BUILTIN_PACKS.map((pack) => projectByName.get(pack.name) ?? pack);
  const builtinNames = new Set(BUILTIN_PACKS.map((pack) => pack.name));
  const extras = projectPacks
    .filter((pack) => !builtinNames.has(pack.name))
    .sort((left, right) => compareStrings(left.name, right.name));
  return [...builtins, ...extras];
}

export function resolvePack(name: string, projectPacks: readonly Pack[]): Pack {
  const packs = availablePacks(projectPacks);
  const pack = packs.find((candidate) => candidate.name === name);
  if (pack) return pack;
  const names = packs.map((candidate) => candidate.name).join(", ");
  throw new Exit(`Unknown pack "${name}"`, `Use one of ${names}, or add .ari/packs/${name}.yaml`);
}

export function gatesHash(
  pack: Pack,
  config: Pick<AriConfig, "agents" | "regression" | "review" | "testGlobs">,
): string {
  const { agents, regression, review, testGlobs } = config;
  const { timeoutSeconds: _, ...judged } = review;
  const stages = pack.stages.map(({ gates, name }) => ({ gates, name }));
  const reviewer = review.agent === undefined ? {} : { reviewer: agents[review.agent] ?? null };
  return sha256Hex(stableStringify({ regression, review: judged, stages, testGlobs, ...reviewer }));
}

export function stageInstruction(stage: Stage, taskId: string): string {
  return stage.instruction.replace(TASK_ID_PLACEHOLDER, taskId);
}

function readPack(value: unknown): Pack {
  const raw = readObject(value, "pack", ["name", "description", "stages"]);
  const stages = readList(raw.stages, "stages", readStage);
  if (stages.length === 0) throw new ValidationError("stages must list at least one stage");
  const seen = new Set<string>();
  for (const [index, stage] of stages.entries()) {
    if (seen.has(stage.name)) throw new ValidationError(`stages[${index}].name repeats "${stage.name}"`);
    seen.add(stage.name);
  }
  return {
    description: readOptionalYaml(raw.description, "", (field) => readString(field, "description")),
    name: readName(raw.name, "name"),
    stages,
  };
}

function readStage(value: unknown, path: string): Stage {
  const raw = readObject(value, path, ["name", "instruction", "gates"]);
  const gates = readList(raw.gates, childPath(path, "gates"), readGate);
  if (gates.length === 0) throw new ValidationError(`${childPath(path, "gates")} must list at least one gate`);
  const kinds = new Set(gates.map((gate) => gate.kind));
  if (kinds.has("tests-unchanged") && !kinds.has("scope")) {
    throw new ValidationError(
      `${childPath(path, "gates")} has tests-unchanged without scope; tests-unchanged covers the test files inside the scope and relies on the scope gate for the rest`,
    );
  }
  return {
    gates,
    instruction: readNonEmptyString(raw.instruction, childPath(path, "instruction")),
    name: readName(raw.name, childPath(path, "name")),
  };
}

function readGate(value: unknown, path: string): Gate {
  const raw = readObject(value, path, ["kind", "select", "expect", "path", "minBytes", "sections", "traceable", "run"]);
  const kind = readEnum(GATE_KINDS, raw.kind, childPath(path, "kind"));
  return GATE_READERS[kind](raw, path);
}

function simpleGate(raw: UnknownRecord, path: string, kind: SimpleGateKind): Gate {
  readObject(raw, path, ["kind"]);
  return { kind };
}

function readChecksGate(raw: UnknownRecord, path: string): Gate {
  const gate = readObject(raw, path, ["kind", "select", "expect"]);
  return checksGate(
    readOptionalYaml(gate.select, "all", (field) => readEnum(CHECK_SELECTIONS, field, childPath(path, "select"))),
    readOptionalYaml(gate.expect, "pass", (field) => readEnum(STAGE_EXPECTATIONS, field, childPath(path, "expect"))),
  );
}

function readArtifactGate(raw: UnknownRecord, path: string): Gate {
  const gate = readObject(raw, path, ARTIFACT_KEYS);
  const artifactPath = readNonEmptyString(gate.path, childPath(path, "path"));
  const escapes = artifactPath.startsWith("/") || artifactPath.split("/").includes("..");
  if (escapes) throw new ValidationError(`${childPath(path, "path")} must stay inside the repository`);
  const sections = readOptionalYaml<string[] | undefined>(gate.sections, undefined, (field) =>
    readSectionNames(field, childPath(path, "sections")),
  );
  const traceable = readOptionalYaml(gate.traceable, false, (field) =>
    readBoolean(field, childPath(path, "traceable")),
  );
  if (traceable && !(sections ?? []).some((name) => headingKey(name) === headingKey(ACCEPTANCE_CRITERIA_SECTION))) {
    throw new ValidationError(
      `${childPath(path, "traceable")} needs "${ACCEPTANCE_CRITERIA_SECTION}" in ${childPath(path, "sections")}`,
    );
  }
  return {
    kind: "artifact",
    minBytes: readOptionalYaml(gate.minBytes, DEFAULT_ARTIFACT_MIN_BYTES, (field) =>
      readNonNegativeInteger(field, childPath(path, "minBytes")),
    ),
    path: artifactPath,
    ...(sections === undefined ? {} : { sections }),
    ...(traceable ? { traceable } : {}),
  };
}

function readSectionNames(value: unknown, path: string): string[] {
  const names = readList(value, path, (item, itemPath) => {
    const name = readNonEmptyString(item, itemPath).trim();
    if (LINE_BREAK.test(name) || name.startsWith("#")) {
      throw new ValidationError(`${itemPath} must be the text of a heading on one line, without leading hashes`);
    }
    return name;
  });
  if (names.length === 0) throw new ValidationError(`${path} must list at least one section`);
  const seen = new Set<string>();
  for (const [index, name] of names.entries()) {
    const key = headingKey(name);
    if (seen.has(key)) throw new ValidationError(`${childPath(path, index)} repeats "${name}"`);
    seen.add(key);
  }
  return names;
}
