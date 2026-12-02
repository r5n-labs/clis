import { describe, expect, test } from "bun:test";
import { parseConfig } from "../../src/domain/config";
import { availablePacks, BUILTIN_PACKS, gatesHash, parsePack, resolvePack } from "../../src/domain/packs";
import type { Gate, Pack } from "../../src/domain/types";
import { exitFrom } from "../helpers/errors";

const DESIGN_TABLE = {
  basic: ["implement: criteria, checks(criteria, pass), invariants, scope, locked"],
  bugfix: [
    "reproduce: checks(expect:regression, fail), scope",
    "fix: regression, checks(all, pass), invariants, scope, locked",
  ],
  refactor: ["refactor: tests-unchanged, checks(all, pass), invariants, scope, locked"],
  sdlc: [
    "design: artifact(.ari/designs/{id}.md, 200), approval",
    "implement: criteria, checks(all, pass), invariants, scope, locked",
    "review: review, checks(all, pass), invariants, scope, locked",
  ],
  "spec-driven": ["specify: criteria, approval", "implement: checks(all, pass), invariants, scope, locked"],
  spike: ["explore: artifact(.ari/designs/{id}.md, 200), scope, locked"],
  feature: [
    "design: artifact(.ari/designs/{id}.md, 200, sections 7, traceable), approval, scope",
    "implement: criteria, checks(all, pass), invariants, scope, locked",
    "review: review, checks(all, pass), invariants, scope, locked",
  ],
  tdd: [
    "red: criteria, checks(criteria, fail), scope",
    "green: checks(all, pass), tests-unchanged, invariants, scope, locked",
    "refactor: checks(all, pass), tests-unchanged, invariants, scope, locked",
  ],
};

function describeGate(gate: Gate): string {
  if (gate.kind === "checks") return `checks(${gate.select}, ${gate.expect})`;
  if (gate.kind === "artifact") {
    const sections = gate.sections === undefined ? "" : `, sections ${gate.sections.length}`;
    return `artifact(${gate.path}, ${gate.minBytes}${sections}${gate.traceable === true ? ", traceable" : ""})`;
  }
  if (gate.kind === "command") return `command(${gate.run})`;
  return gate.kind;
}

function describePack(pack: Pack): string[] {
  return pack.stages.map((stage) => `${stage.name}: ${stage.gates.map(describeGate).join(", ")}`);
}

const HOTFIX = `name: hotfix
description: Smallest safe fix with a regression proof
stages:
  - name: fix
    instruction: Write a regression test, then the fix.
    gates:
      - { kind: regression }
      - { kind: checks, select: all, expect: pass }
      - { kind: scope }
`;

function pack(name: string, instruction = "Do it."): Pack {
  return { description: "", name, stages: [{ gates: [{ kind: "scope" }], instruction, name: "only" }] };
}

describe("BUILTIN_PACKS", () => {
  test("implement the design's pack table in order", () => {
    expect(BUILTIN_PACKS.map((builtin) => builtin.name)).toEqual([
      "basic",
      "sdlc",
      "tdd",
      "bugfix",
      "spec-driven",
      "refactor",
      "spike",
      "feature",
    ]);
    expect(Object.fromEntries(BUILTIN_PACKS.map((builtin) => [builtin.name, describePack(builtin)]))).toEqual(
      DESIGN_TABLE,
    );
  });

  test("give the feature pack the implement and review stages of sdlc, with a design that is traced and approved", () => {
    const sdlc = resolvePack("sdlc", []);
    const feature = resolvePack("feature", []);

    expect(feature.stages.slice(1)).toEqual(sdlc.stages.slice(1));
    expect(feature.stages[0]?.name).toBe("design");
    expect(feature.stages[0]?.gates[0]).toEqual({
      kind: "artifact",
      minBytes: 200,
      path: ".ari/designs/{id}.md",
      sections: [
        "Problem",
        "Context",
        "Options",
        "Decision",
        "Acceptance criteria",
        "Scope",
        "Risks and open questions",
      ],
      traceable: true,
    });
  });

  test("satisfy the project pack format", () => {
    for (const builtin of BUILTIN_PACKS) {
      expect(parsePack(JSON.stringify(builtin))).toEqual(builtin);
    }
  });
});

describe("parsePack", () => {
  test("parses the design's project pack example", () => {
    expect(parsePack(HOTFIX)).toEqual({
      description: "Smallest safe fix with a regression proof",
      name: "hotfix",
      stages: [
        {
          gates: [{ kind: "regression" }, { expect: "pass", kind: "checks", select: "all" }, { kind: "scope" }],
          instruction: "Write a regression test, then the fix.",
          name: "fix",
        },
      ],
    });
  });

  test("reads the sections and the traceability of an artifact gate", () => {
    const text = `name: designed
stages:
  - name: design
    instruction: Write it.
    gates:
      - kind: artifact
        path: ".ari/designs/{id}.md"
        minBytes: 10
        sections: [Decision, "  Acceptance criteria  "]
        traceable: true
      - { kind: artifact, path: "notes/{id}.md", sections: [Notes], traceable: false }
`;

    expect(parsePack(text).stages[0]?.gates).toEqual([
      {
        kind: "artifact",
        minBytes: 10,
        path: ".ari/designs/{id}.md",
        sections: ["Decision", "Acceptance criteria"],
        traceable: true,
      },
      { kind: "artifact", minBytes: 200, path: "notes/{id}.md", sections: ["Notes"] },
    ]);
  });

  test("applies gate defaults", () => {
    const text = `name: docs
stages:
  - name: write
    instruction: Write it.
    gates:
      - { kind: artifact, path: "docs/{id}.md" }
      - { kind: checks }
      - { kind: command, run: "bun run lint:docs" }
`;

    expect(parsePack(text).stages[0]?.gates).toEqual([
      { kind: "artifact", minBytes: 200, path: "docs/{id}.md" },
      { expect: "pass", kind: "checks", select: "all" },
      { kind: "command", run: "bun run lint:docs" },
    ]);
    expect(parsePack(text).description).toBe("");
  });

  test.each([
    ["name: [x", "the pack file is not valid YAML"],
    ["- name: x", "pack must be an object"],
    ["name: Hot Fix\nstages: []", "stages must list at least one stage"],
    ["name: Hot Fix\nstages: [{name: a, instruction: b, gates: [{kind: scope}]}]", "name must be lower-case letters"],
    ["name: x\nstages: [{name: a, instruction: b, gates: []}]", "stages[0].gates must list at least one gate"],
    [
      "name: x\nstages: [{name: a, instruction: '', gates: [{kind: scope}]}]",
      "stages[0].instruction must not be empty",
    ],
    [
      "name: x\nstages: [{name: a, instruction: b, gates: [{kind: scope}]}, {name: a, instruction: c, gates: [{kind: scope}]}]",
      'stages[1].name repeats "a"',
    ],
    ["name: x\nstages: [{name: a, instruction: b, gates: [{kind: vibes}]}]", "stages[0].gates[0].kind must be one of"],
    [
      "name: x\nstages: [{name: a, instruction: b, gates: [{kind: scope, select: all}]}]",
      'stages[0].gates[0] has unknown key "select"; expected kind',
    ],
    [
      "name: x\nstages: [{name: a, instruction: b, gates: [{kind: checks, select: some}]}]",
      "stages[0].gates[0].select must be one of all, criteria, expect:pass, expect:fail, expect:regression",
    ],
    [
      "name: x\nstages: [{name: a, instruction: b, gates: [{kind: checks, expect: regression}]}]",
      "stages[0].gates[0].expect must be one of pass, fail",
    ],
    [
      "name: x\nstages: [{name: a, instruction: b, gates: [{kind: artifact, path: ../out.md}]}]",
      "stages[0].gates[0].path must stay inside the repository",
    ],
    [
      "name: x\nstages: [{name: a, instruction: b, gates: [{kind: artifact, path: a.md, sections: []}]}]",
      "stages[0].gates[0].sections must list at least one section",
    ],
    [
      "name: x\nstages: [{name: a, instruction: b, gates: [{kind: artifact, path: a.md, sections: Decision}]}]",
      "stages[0].gates[0].sections must be a list",
    ],
    [
      "name: x\nstages: [{name: a, instruction: b, gates: [{kind: artifact, path: a.md, sections: ['## Decision']}]}]",
      "stages[0].gates[0].sections[0] must be the text of a heading on one line, without leading hashes",
    ],
    [
      "name: x\nstages: [{name: a, instruction: b, gates: [{kind: artifact, path: a.md, sections: ['']}]}]",
      "stages[0].gates[0].sections[0] must not be empty",
    ],
    [
      "name: x\nstages: [{name: a, instruction: b, gates: [{kind: artifact, path: a.md, sections: [Decision, ' decision ']}]}]",
      'stages[0].gates[0].sections[1] repeats "decision"',
    ],
    [
      "name: x\nstages: [{name: a, instruction: b, gates: [{kind: artifact, path: a.md, traceable: yes}]}]",
      "stages[0].gates[0].traceable must be true or false",
    ],
    [
      "name: x\nstages: [{name: a, instruction: b, gates: [{kind: artifact, path: a.md, traceable: true}]}]",
      'stages[0].gates[0].traceable needs "Acceptance criteria" in stages[0].gates[0].sections',
    ],
    [
      "name: x\nstages: [{name: a, instruction: b, gates: [{kind: artifact, path: a.md, traceable: true, sections: [Decision]}]}]",
      'stages[0].gates[0].traceable needs "Acceptance criteria" in stages[0].gates[0].sections',
    ],
    [
      "name: x\nstages: [{name: a, instruction: b, gates: [{kind: scope, sections: [Decision]}]}]",
      'stages[0].gates[0] has unknown key "sections"; expected kind',
    ],
    [
      "name: x\nstages: [{name: a, instruction: b, gates: [{kind: command}]}]",
      "stages[0].gates[0].run must be a string",
    ],
    [
      "name: x\nstages: [{name: a, instruction: b, gates: [{kind: tests-unchanged}]}]",
      "stages[0].gates has tests-unchanged without scope",
    ],
  ])("rejects %j", (text, message) => {
    const error = exitFrom(() => parsePack(text, "pack .ari/packs/x.yaml"));

    expect(error.message).toStartWith(`Invalid pack .ari/packs/x.yaml: ${message}`);
  });
});

describe("resolvePack", () => {
  test("finds built-in and project packs", () => {
    const hotfix = parsePack(HOTFIX);

    expect(resolvePack("tdd", [hotfix]).stages.map((stage) => stage.name)).toEqual(["red", "green", "refactor"]);
    expect(resolvePack("hotfix", [hotfix])).toBe(hotfix);
  });

  test("lets a project pack replace a built-in pack of the same name", () => {
    const tdd = pack("tdd");

    expect(resolvePack("tdd", [tdd])).toBe(tdd);
    expect(availablePacks([pack("zeta"), tdd, pack("alpha")]).map((available) => available.name)).toEqual([
      "basic",
      "sdlc",
      "tdd",
      "bugfix",
      "spec-driven",
      "refactor",
      "spike",
      "feature",
      "alpha",
      "zeta",
    ]);
  });

  test("names the available packs when the pack is unknown", () => {
    const error = exitFrom(() => resolvePack("waterfall", [pack("hotfix")]));

    expect(error.message).toBe('Unknown pack "waterfall"');
    expect(error.hint).toBe(
      "Use one of basic, sdlc, tdd, bugfix, spec-driven, refactor, spike, feature, hotfix, or add .ari/packs/waterfall.yaml",
    );
  });
});

describe("gatesHash", () => {
  const basic = BUILTIN_PACKS[0] as Pack;

  test("keeps the hash of every built-in pack, so frozen tasks never need an amendment", () => {
    const hashes = Object.fromEntries(
      BUILTIN_PACKS.map((builtin) => [builtin.name, gatesHash(builtin, parseConfig({}))]),
    );

    expect(hashes).toEqual({
      basic: "58665809a835043b73e73152955dfa53993b8565e8a7724580cbde9d95dd7bab",
      bugfix: "1d9d6a85e2be25bbffe3937a291b6e5865109f9a02781cb7a0731a15d5d9aec9",
      feature: "38df9bc755f2487f973bcac75699df910efbc63d74a566d2052906b2f667c8eb",
      refactor: "9ed0eb3deb7f6164824e0d82d4af2aa2ea0034f9c49d1a88c33050bbaa4aa2ed",
      sdlc: "894338bc84a77e5429dac88107b4a74a30cf433b82ac33eebc4846678e937852",
      "spec-driven": "c9d63f0218e50c80cef1c4b4dabb2c124d0d4cefca998e1e36377b882173d77e",
      spike: "d1f153d23a0fe4b047abfbd79fa27f6ab41dd2026ae214c61e81be7de8878490",
      tdd: "4a415be3a7823c6f86d8495e543506b0ff9fb5a4b871edf4086da2550fe66b86",
    });
  });

  test("covers the sections and the traceability of an artifact gate only when they are set", () => {
    const hash = (gate: string): string =>
      gatesHash(
        parsePack(`name: x\nstages: [{name: a, instruction: b, gates: [{kind: artifact, path: a.md${gate}}]}]`),
        parseConfig({}),
      );
    const plain = hash("");

    expect(hash(", traceable: false")).toBe(plain);
    expect(hash(", sections: [Decision]")).not.toBe(plain);
    expect(hash(", sections: [Decision]")).not.toBe(hash(", sections: [Decision, Scope]"));
    expect(hash(", sections: [Acceptance criteria], traceable: true")).not.toBe(
      hash(", sections: [Acceptance criteria]"),
    );
  });
  const reviewers = { codex: { command: ["codex", "exec", "{prompt}"], roles: ["review"] } };

  test("keeps the hashes that records froze before review agents existed", () => {
    expect(gatesHash(basic, parseConfig({}))).toBe("58665809a835043b73e73152955dfa53993b8565e8a7724580cbde9d95dd7bab");
    expect(gatesHash(basic, parseConfig({ review: { command: "bun run review" } }))).toBe(
      "a139206ab258646d101b0cf59b178ba5f0e64b9d22dbd2b930831c3004bead99",
    );
    expect(gatesHash(basic, parseConfig({ agents: reviewers }))).toBe(gatesHash(basic, parseConfig({})));
  });

  test("keeps the hashes of review agents that do not use inheritEnv", () => {
    const review = { review: { agent: "codex" } };
    const scoped = { codex: { ...reviewers.codex, env: ["OPENAI_API_KEY"] } };
    expect(gatesHash(basic, parseConfig({ agents: reviewers, ...review }))).toBe(
      "af00a64757acf551b5166cc88648fbe969ae8eb70f835719027605601de64810",
    );
    expect(gatesHash(basic, parseConfig({ agents: scoped, ...review }))).toBe(
      "a3cb982d53934dfbf3dca7381c9d960e37309f3cf273188dc47de71513301388",
    );
  });

  test("covers the review agent's choice to inherit the whole environment", () => {
    const hash = (inheritEnv?: boolean): string =>
      gatesHash(
        basic,
        parseConfig({
          agents: { codex: { ...reviewers.codex, ...(inheritEnv === undefined ? {} : { inheritEnv }) } },
          review: { agent: "codex" },
        }),
      );
    expect(new Set([hash(), hash(true), hash(false)]).size).toBe(3);
  });

  test("ignores the knowledge section, so sleep settings never invalidate frozen gates", () => {
    const sleepy = parseConfig({
      knowledge: { decayAfterTasks: 3, maxBytes: 5000, rehearsalTasks: 0, sleepOnStop: true },
    });
    expect(gatesHash(basic, sleepy)).toBe("58665809a835043b73e73152955dfa53993b8565e8a7724580cbde9d95dd7bab");
  });

  test("ignores the snapshots section, so changing it never invalidates frozen gates", () => {
    const configured = parseConfig({ snapshots: { auto: false, keep: 3 } });
    expect(gatesHash(basic, configured)).toBe("58665809a835043b73e73152955dfa53993b8565e8a7724580cbde9d95dd7bab");
  });

  test("ignores the session brief settings, so changing them never invalidates frozen gates", () => {
    const configured = parseConfig({ context: { briefBytes: 300 }, hooks: { brief: false } });
    expect(gatesHash(basic, configured)).toBe("58665809a835043b73e73152955dfa53993b8565e8a7724580cbde9d95dd7bab");
  });

  test("covers review.argus, so that dropping the evidence of a review is an amendment", () => {
    const hash = (argus?: Record<string, unknown>): string =>
      gatesHash(basic, parseConfig({ review: argus === undefined ? {} : { argus: { config: "a.json", ...argus } } }));
    const hashes = [
      hash(),
      hash({}),
      hash({ mode: "run" }),
      hash({ limit: 3 }),
      hash({ maxBytes: 100 }),
      hash({ command: ["bun", "argus.js"] }),
      hash({ config: "b.json" }),
    ];

    expect(hashes[0]).toBe("58665809a835043b73e73152955dfa53993b8565e8a7724580cbde9d95dd7bab");
    expect(new Set(hashes).size).toBe(hashes.length);
    expect(hash({ command: ["argus"], limit: 25, maxBytes: 6000, mode: "cached" })).toBe(hash({}));
  });

  test("keeps the hash of every configuration with review.argus that does not turn verdicts on", () => {
    const hash = (argus: Record<string, unknown>): string =>
      gatesHash(basic, parseConfig({ review: { argus: { config: "a.json", ...argus } } }));

    expect(hash({})).toBe("5e2a5c01234fe257b5407576725767dc42e68459ec0cb00464cb450371c5ec44");
    expect(hash({ limit: 3, mode: "run" })).toBe("9854b5e3cde9a941f06d4558ab6f9992a52be8f5ed145b2f4eb4b79d1e6fbe2a");
    expect(hash({ verdicts: false })).toBe(hash({}));
    expect(hash({ verdicts: true })).not.toBe(hash({}));
  });

  test("covers the review agent, its model and its configuration", () => {
    const agent = gatesHash(basic, parseConfig({ agents: reviewers, review: { agent: "codex" } }));
    const model = gatesHash(basic, parseConfig({ agents: reviewers, review: { agent: "codex", model: "gpt-5.5" } }));
    const changed = gatesHash(
      basic,
      parseConfig({ agents: { codex: { ...reviewers.codex, timeoutSeconds: 60 } }, review: { agent: "codex" } }),
    );
    expect(new Set([gatesHash(basic, parseConfig({})), agent, model, changed]).size).toBe(4);
  });
});
