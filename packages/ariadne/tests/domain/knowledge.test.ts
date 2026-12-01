import { describe, expect, test } from "bun:test";
import { normaliseText, parseEntry, serialiseEntry } from "../../src/domain/knowledge";
import type { KnowledgeEntry } from "../../src/domain/types";
import { exitFrom } from "../helpers/errors";

const DESIGN_EXAMPLE = `---
kind: constraint
scope: ["packages/atlas/src/**"]
sources: ["add-profile-inheritance"]
status: active
supersedes: []
created: "2026-11-29"
---
Profile resolution must stay synchronous: \`atlas run\` resolves before spawning.
`;

const ENTRY: KnowledgeEntry = {
  created: "2026-11-29",
  id: "profile-resolution-must-stay",
  kind: "constraint",
  scope: ["packages/atlas/src/**"],
  sources: ["add-profile-inheritance"],
  status: "active",
  supersededBy: null,
  supersedes: [],
  text: "Profile resolution must stay synchronous: `atlas run` resolves before spawning.",
};

describe("parseEntry", () => {
  test("parses the design's example entry and applies defaults", () => {
    expect(parseEntry("profile-resolution-must-stay", DESIGN_EXAMPLE)).toEqual(ENTRY);
  });

  test.each([
    [
      DESIGN_EXAMPLE.replace("kind: constraint", "kind: rumour"),
      "kind must be one of fact, decision, constraint, pattern, gotcha",
    ],
    [
      DESIGN_EXAMPLE.replace('created: "2026-11-29"', 'created: "29/11/2026"'),
      'created must be a YYYY-MM-DD date, got "29/11/2026"',
    ],
    [DESIGN_EXAMPLE.replace('created: "2026-11-29"\n', ""), "created is required"],
    [DESIGN_EXAMPLE.replace("status: active", "status: retired"), "status must be one of active, archived"],
    [
      DESIGN_EXAMPLE.replace('scope: ["packages/atlas/src/**"]', 'scope: ["../outside/**"]'),
      "scope[0] must not contain a .. segment",
    ],
    [
      DESIGN_EXAMPLE.replace("supersedes: []", "supersedes: []\nweight: 3"),
      'front matter has unknown key "weight"; expected kind, scope, sources, status, supersedes, supersededBy, created',
    ],
    [DESIGN_EXAMPLE.replace(/---\nProfile[\s\S]*$/, "---\n\n"), "the entry text is empty"],
  ])("rejects an invalid entry (%#)", (text, message) => {
    const error = exitFrom(() => parseEntry("kid", text));

    expect(error.message).toBe(`Invalid knowledge entry "kid": ${message}`);
    expect(error.hint).toBe("Restore .ari/knowledge/kid.md from git");
  });
});

describe("serialiseEntry", () => {
  test("writes fixed-order, JSON-quoted front matter", () => {
    expect(serialiseEntry({ ...ENTRY, status: "archived", supersededBy: "older-entry" })).toBe(`---
kind: "constraint"
scope: ["packages/atlas/src/**"]
sources: ["add-profile-inheritance"]
status: "archived"
supersedes: []
supersededBy: "older-entry"
created: "2026-11-29"
---
Profile resolution must stay synchronous: \`atlas run\` resolves before spawning.
`);
  });

  test.each([
    ["plain values", ENTRY],
    [
      "YAML-significant characters",
      {
        ...ENTRY,
        scope: ["src/{a,b}/**", "docs/#notes: draft.md", 'it\'s "quoted"\\path'],
        sources: ["yes", "null", "123", "- dash", "~"],
        supersededBy: "true",
        supersedes: ["emoji-🧵", "żółw-entry", "tab\tand\nnewline"],
        text: "---\nA body may contain a delimiter line.\n---",
      },
    ],
  ])("round-trips %s through Bun.YAML", (_case, entry) => {
    expect(parseEntry(entry.id, serialiseEntry(entry))).toEqual(entry);
  });
});

describe("normaliseText", () => {
  test("lower-cases and collapses white space", () => {
    expect(normaliseText("  Use  The\tCACHE\n\nfirst ")).toBe("use the cache first");
  });
});
