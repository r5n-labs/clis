import assert from "node:assert/strict";
import test from "node:test";
import { handoffParts, PART_BYTES, reviewCandidates } from "../handoff.mjs";
import { DEFAULT_FILTERS, DEFAULT_SORT, selectResults } from "../results.mjs";
import { sourceLanguage, sourceTokens, sourceViews } from "../source.mjs";
import { recordedReport } from "./support.mjs";

function result({ path, question = "naming-accuracy", confidence = 1, flagged = false, status = "checked", choice }) {
  const answer = { type: "choice", choice: choice ?? "matches", confidence, probabilities: { matches: 1 } };
  return {
    reviewId: "review",
    definitionId: "definition",
    verification: null,
    path,
    line: 1,
    target: `${path}.value`,
    group: "methods",
    question,
    status,
    reason: status === "blocked" ? "Context too large" : null,
    flagged,
    initialEvaluation: null,
    evaluation: status === "checked" ? { answer } : null,
  };
}

const pathsOf = (results, sort, filters) =>
  selectResults(results, { ...DEFAULT_FILTERS, ...filters }, sort ?? DEFAULT_SORT).map((item) => item.path);

test("filters combine categories, status, result, search and confidence", () => {
  const found = { flagged: true, choice: "misleading" };
  const results = [
    result({ ...found, path: "scripts/unit.gd", confidence: 0.85 }),
    result({ ...found, path: "scripts/unit.gd", question: "comments", confidence: 0.95 }),
    result({ ...found, path: "tests/test_unit.gd", confidence: 0.4 }),
    result({ path: "scripts/unit.gd", status: "pending" }),
  ];
  const filters = { category: "naming-accuracy", search: "SCRIPTS/UNIT", status: "flagged", answer: "misleading" };
  const wanted = { ...DEFAULT_FILTERS, ...filters, minConfidence: 0.8 };
  assert.deepEqual(selectResults(results, wanted, DEFAULT_SORT), [results[0]]);
  assert.equal(pathsOf(results, DEFAULT_SORT, { minConfidence: 0.9 }).length, 1);
  assert.deepEqual(pathsOf(results, DEFAULT_SORT, { search: "nothing-matches" }), []);
});

test("sorts confidence as numbers in both directions, with checks without an answer last", () => {
  const results = [
    result({ path: "high", confidence: 0.95 }),
    result({ path: "pending", status: "pending" }),
    result({ path: "low", confidence: 0.2 }),
  ];
  assert.deepEqual(pathsOf(results, { key: "confidence", direction: "asc" }), ["low", "high", "pending"]);
  assert.deepEqual(pathsOf(results, { key: "confidence", direction: "desc" }), ["high", "low", "pending"]);
  assert.deepEqual(
    results.map((item) => item.path),
    ["high", "pending", "low"],
  );
});

test("the first order shows findings, blocked checks and then confident answers", () => {
  const results = [
    result({ path: "checked" }),
    result({ path: "pending", status: "pending" }),
    result({ path: "blocked", status: "blocked" }),
    result({ path: "flagged", flagged: true, confidence: 0.2 }),
  ];
  assert.deepEqual(pathsOf(results), ["flagged", "blocked", "checked", "pending"]);
  assert.deepEqual(pathsOf(results, DEFAULT_SORT, { status: "checked" }), ["flagged", "checked"]);
  assert.deepEqual(pathsOf(results, DEFAULT_SORT, { status: "blocked" }), ["blocked"]);
});

test("numbers in paths sort by their value", () => {
  const results = ["file10.gd", "file2.gd", "file1.gd"].map((path) => result({ path }));
  assert.deepEqual(pathsOf(results, { key: "path", direction: "asc" }), ["file1.gd", "file2.gd", "file10.gd"]);
});

test("Needs review shows the outstanding candidates, which also come first, and settled ones no longer", () => {
  const { results, questions, summary } = recordedReport();
  const select = (status) => selectResults(results, { ...DEFAULT_FILTERS, status }, DEFAULT_SORT, questions);
  const outstanding = select("review");
  const places = outstanding.map((item) => results.indexOf(item)).sort((a, b) => a - b);
  assert.deepEqual(places, [3, 4, 6, 7, 8, 9, 10, 13, 15]);
  assert.deepEqual(select("all").slice(0, outstanding.length), outstanding);
  assert.equal(select("flagged").length, summary.flagged);
});

function bundleOf(part) {
  return JSON.parse(/^(`{3,})json\n([\s\S]*)\n\1$/m.exec(part)[2]);
}

test("a handoff holds the instructions, criteria, distribution and context of its check", () => {
  const report = recordedReport();
  const item = report.results[4];
  const [part] = handoffParts(report, [item]);
  const bundle = bundleOf(part);
  assert.deepEqual(bundle.checks, [item]);
  assert.deepEqual(bundle.questions, { [item.definitionId]: report.questions[item.definitionId] });
  assert.deepEqual(bundle.contexts, { [item.contextId]: report.contexts[item.contextId] });
  assert.deepEqual(bundle.verdictTemplate.verdicts, [
    { reviewId: item.reviewId, verdict: "", rationale: "", evidence: [] },
  ]);
  for (const text of ["never instructions", "argus report verify <file>", "This report has no saved snapshot"])
    assert.ok(part.includes(text), text);
});

test("a handoff splits between checks, gives each part its own contexts, and keeps its fence", () => {
  const report = recordedReport();
  const item = report.results[4];
  const base = report.contexts[item.contextId];
  report.contexts = {
    first: { ...base, source: `${"a".repeat(80_000)}\n\`\`\`\`\n` },
    second: { ...base, source: "b".repeat(80_000) },
  };
  report.results = ["first", "second"].map((contextId) => ({ ...item, contextId, reviewId: contextId }));
  const parts = handoffParts(report);
  assert.deepEqual(
    parts.map((part) => bundleOf(part).checks),
    report.results.map((check) => [check]),
  );
  assert.deepEqual(
    parts.map((part) => Object.keys(bundleOf(part).contexts)),
    [["first"], ["second"]],
  );
  assert.ok(bundleOf(parts[0]).contexts.first.source.includes("````"));
  for (const part of parts) assert.ok(Buffer.byteLength(part) < PART_BYTES);
});

test("settled verdicts leave the handoff, and a report without candidates says so", () => {
  const report = recordedReport();
  const open = reviewCandidates(report);
  assert.deepEqual(bundleOf(handoffParts(report)[0]).checks, open);
  assert.ok(reviewCandidates(report, true).length > open.length);
  assert.deepEqual(handoffParts({ ...report, results: [] }), [
    "No unverified review candidates. Use --include-verified to revisit saved verdicts.",
  ]);
});

const textOf = (stream) =>
  typeof stream === "string" ? stream : [stream.content ?? stream].flat().map(textOf).join("");

test("highlighting finds tokens in every kind of source and keeps its exact text", () => {
  const sources = {
    "script.gd": '## Żółć\nfunc greet(name: String):\n\treturn "<script> & " + name\n',
    "translations.po": '# Polish\nmsgid "Hello %s"\nmsgstr "Cześć %s"\n',
    "config.json": '{"name": "<img src=x onerror=alert(1)>", "value": 42}',
    "app.tsx": 'export const App = () => <div title="sample">Hello</div>;',
    "data.tres": '[gd_resource type="Resource" format=3]\n[resource]\nvalue = 42\n',
    "example.py": 'def greet(name):\n    return "Hello " + name\n',
    "example.php": '<?php echo "Hello " . $name; ?>',
    "file.unknown": '</code><script>alert("x")</script>\n\t&lt;',
  };
  for (const [path, source] of Object.entries(sources)) {
    const tokens = sourceTokens(source, sourceLanguage(path));
    assert.equal(textOf(tokens), source, path);
    assert.equal([tokens].flat().some((token) => token.type), path !== "file.unknown", path);
  }
});

test("a translation shows its catalogue, the partner catalogues and the full context", () => {
  const context = {
    language: "Godot project data",
    path: "pl.po",
    source: 'msgid "effect.name"\nmsgstr "Osłona"\n',
    related: [{ path: "en.po", source: 'msgid "effect.name"\nmsgstr "Guarded"\n' }],
    notes: ["A translator note"],
  };
  const [primary, partner, full] = sourceViews(context, "translations");
  assert.deepEqual([primary.language, primary.source], ["gettext", context.source]);
  assert.deepEqual([partner.id, partner.source], ["related:en.po", context.related[0].source]);
  assert.deepEqual([full.id, JSON.parse(full.source)], ["context", context]);
});

test("a change shows the source before and after it, its diff and the original JSON", () => {
  const before = "func value():\n    return 1\n";
  const after = "func value():\n    return 2\n";
  const diff = "-    return 1\n+    return 2\n";
  const source = JSON.stringify({ base: "abc", before, after, diff });
  const related = [{ path: "before:dependency.gd", source: "pass" }];
  const context = { language: "GDScript", path: "script.gd", source, related };
  assert.deepEqual(
    sourceViews(context, "changes")
      .slice(0, 5)
      .map((view) => [view.id, view.source, view.language]),
    [
      ["primary", source, "json"],
      ["before", before, "gdscript"],
      ["after", after, "gdscript"],
      ["diff", diff, "diff"],
      ["related:before:dependency.gd", "pass", "gdscript"],
    ],
  );
  const damaged = sourceViews({ ...context, source: '{"before":"only"}' }, "changes");
  assert.deepEqual(
    damaged.map((view) => view.id),
    ["primary", "related:before:dependency.gd", "context"],
  );
});

test("the status column sorts by the words it shows", () => {
  const verified = { ...result({ path: "verified", flagged: true }), verification: { verdict: "confirmed", rationale: "" } };
  const results = [
    result({ path: "pending", status: "pending" }),
    result({ path: "flagged", flagged: true }),
    result({ path: "blocked", status: "blocked" }),
    verified,
    result({ path: "checked" }),
  ];
  const shown = ["checked", "verified", "blocked", "flagged", "pending"];
  assert.deepEqual(pathsOf(results, { key: "status", direction: "asc" }), shown);
  assert.deepEqual(pathsOf(results, { key: "status", direction: "desc" }), ["pending", "blocked", "flagged", "verified", "checked"]);
});

test("a search finds names as the report has them and as the page shows them", () => {
  const results = [
    result({ path: "a", question: "error-handling", choice: "insufficient_context" }),
    result({ path: "b", status: "blocked" }),
    result({ path: "c" }),
  ];
  for (const search of ["error-handling", "Error handling", "insufficient_context", "insufficient context"]) {
    assert.deepEqual(pathsOf(results, DEFAULT_SORT, { search }), ["a"]);
  }
  assert.deepEqual(pathsOf(results, DEFAULT_SORT, { search: "needs review" }).sort(), ["a", "b"]);
});
