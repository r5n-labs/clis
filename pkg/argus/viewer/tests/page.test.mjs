import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { showReport } from "../page.mjs";
import { newRoot, recordedReport } from "./support.mjs";

function shown(report) {
  const root = newRoot();
  showReport(root, report);
  return root;
}

function longReport(length) {
  const report = recordedReport();
  report.results = Array.from({ length }, (_, index) => ({
    ...report.results[0],
    reviewId: `review-${index}`,
    target: `Example.value_${index}`,
    line: index + 1,
  }));
  report.summary.questions = length;
  return report;
}

const targets = (root) => root.all("td", { class: "target-cell" }).map((cell) => cell.one("code").textContent);
const details = (root) => root.all("div", { class: "result-details" });

/** The details of the check at `place` of the recorded report. */
function detailsOf(report, place) {
  const root = shown(report);
  root.one("button", { class: "expand-button", value: report.results[place].reviewId }).click();
  return root.one("div", { class: "result-details" });
}

test("a long report shows fifty checks at a time, between pages that exist", () => {
  const root = shown(longReport(51));
  assert.equal(targets(root).length, 50);
  const place = () => root.one("footer", { class: "pagination" }).textContent;
  assert.equal(place(), "1–50 of 51← PreviousPage 1 of 2Next →");
  assert.equal(root.button("← Previous").disabled, true);
  root.button("Next →").click();
  assert.deepEqual(targets(root), ["Example.value_50"]);
  assert.equal(place(), "51–51 of 51← PreviousPage 2 of 2Next →");
  assert.equal(root.button("Next →").disabled, true);
  root.one("button", { value: "path" }).click();
  assert.equal(targets(root).length, 50);
});

test("every control narrows the list, says so, and is taken back by one button", () => {
  const report = recordedReport();
  const root = shown(report);
  const count = root.one("div", { class: "results-count" });
  const field = (name) => root.all("select", { name })[0] ?? root.one("input", { name });
  const narrows = (expected) => {
    assert.ok(count.textContent.startsWith(`${expected} matching checks`), count.textContent);
    assert.equal(targets(root).length, expected);
    root.all("button", { class: "reset-button" }).at(-1).click();
    assert.equal(targets(root).length, report.results.length);
  };
  const having = (wanted) => report.results.filter(wanted).length;

  field("status").enter("pending");
  assert.equal(root.one("button", { class: "summary-card summary-pending" }).attributes["aria-pressed"], "true");
  narrows(report.summary.pending);
  assert.equal(field("status").value, "all");
  field("group").enter("tests");
  narrows(having((item) => item.group === "tests"));
  field("answer").enter("okay");
  narrows(having((item) => item.evaluation?.answer.choice === "okay"));
  field("confidence").enter("250");
  assert.equal(field("confidence").value, "100");
  narrows(having((item) => item.evaluation?.answer.confidence === 1));
  const nav = root.one("nav", { "aria-label": "Check categories" });
  nav.one("button", { value: "members" }).click();
  assert.equal(nav.one("button", { value: "members" }).attributes["aria-pressed"], "true");
  narrows(having((item) => item.question === "members"));
  root.one("button", { value: "blocked" }).click();
  assert.equal(field("status").value, "blocked");
  narrows(report.summary.blocked);
});

test("a search waits for the last key, and an empty list offers to clear it", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const report = recordedReport();
  const root = shown(report);
  const search = root.one("input", { name: "search" });
  search.enter("play");
  search.enter("player.gd");
  assert.equal(targets(root).length, report.results.length);
  assert.ok(root.textContent.includes("matching checks · Updating…"));
  t.mock.timers.runAll();
  assert.equal(targets(root).length, 3);
  assert.ok(!root.textContent.includes("Updating…"));

  search.enter("nothing has this text");
  t.mock.timers.runAll();
  assert.ok(root.textContent.includes("No matching checks"));
  assert.deepEqual(root.all("table"), []);
  root.button("Clear filters").click();
  assert.equal(search.value, "");
  assert.equal(targets(root).length, report.results.length);
});

test("a heading sorts by its column, and turns the order round on the second click", () => {
  const root = shown(recordedReport());
  const heading = () => root.all("th").find((cell) => cell.textContent.startsWith("Location"));
  const paths = () => root.all("td", { class: "path-cell" }).map((cell) => cell.one("span").textContent);
  assert.equal(heading().attributes["aria-sort"], "none");
  root.one("button", { value: "path" }).click();
  assert.equal(heading().attributes["aria-sort"], "ascending");
  assert.ok(root.textContent.includes("Sorted by path · ascending"));
  const ascending = paths();
  assert.equal(ascending[0], "game/player.gd");
  root.one("button", { value: "path" }).click();
  assert.equal(heading().attributes["aria-sort"], "descending");
  assert.deepEqual(paths(), ascending.toReversed());
});

test("one check at a time shows its details, and keeps the source that was chosen in them", () => {
  const report = recordedReport();
  const root = shown(report);
  const toggle = (place) => root.one("button", { class: "expand-button", value: report.results[place].reviewId });
  const language = () => root.one("span", { class: "source-language" }).textContent;
  assert.deepEqual(details(root), []);
  toggle(1).click();
  assert.equal(toggle(1).attributes["aria-expanded"], "true");
  assert.equal(language(), "typescript");
  root.one("div", { class: "source-toolbar" }).one("select").enter("context");
  assert.equal(language(), "json");
  root.one("button", { value: "path" }).click();
  assert.equal(language(), "json");

  toggle(0).click();
  assert.equal(toggle(1).attributes["aria-expanded"], "false");
  assert.equal(details(root).length, 1);
  assert.equal(language(), "typescript");
  toggle(0).click();
  assert.deepEqual(details(root), []);
});

test("details show the question, the answer, the verdict and the evaluated source with its supporting files", () => {
  const report = recordedReport();
  const text = detailsOf(report, 0).textContent;
  const context = report.contexts[report.results[0].contextId];
  for (const title of ["Review question", "Review context", "Static analysis gaps", "Answer distribution"])
    assert.ok(text.includes(title), title);
  for (const { path } of context.related) assert.ok(text.includes(`Supporting · ${path}`), path);
  assert.ok(text.includes("Verified: Confirmed — Read src/a.ts (reviewer, v1)"));
  assert.ok(text.includes("Exact source and supporting context supplied for this evaluation."));
});

test("a check without an answer shows its question, verdict and planned source, and nothing of an evaluation", () => {
  for (const [place, title] of [
    [13, "Waiting for evaluation"],
    [15, "This check could not run"],
  ]) {
    const report = recordedReport();
    report.results[place].verification = report.results[0].verification;
    const text = detailsOf(report, place).textContent;
    const { instructions } = report.results[place];
    for (const part of [title, instructions, "reviewer, v1", "Problem", "Planned source · not evaluated"])
      assert.ok(text.includes(part), `${title}: ${part}`);
    for (const absent of [
      "Answer distribution",
      "Concern probability",
      "Not selected as a candidate",
      "Cache fingerprints",
      "Exact source and supporting context supplied for this evaluation.",
    ])
      assert.ok(!text.includes(absent), `${title}: ${absent}`);
    assert.equal(text.includes("The request would exceed 120000 bytes"), place === 15);
  }
});

test("a diff colours what was added and what was removed", () => {
  const report = recordedReport();
  const [item] = report.results;
  const change = { before: "old\n", after: "new\n", diff: "-old\n+new\n" };
  item.group = "changes";
  report.contexts[item.contextId].source = JSON.stringify(change);
  const code = detailsOf(report, 0).one("div", { class: "source-viewer" });
  assert.equal(code.one("pre").textContent, "new\n");
  code.one("select").enter("diff");
  assert.equal(code.one("span", { class: "token deleted-sign deleted" }).textContent, "-old\n");
  assert.equal(code.one("span", { class: "token inserted-sign inserted" }).textContent, "+new\n");
});

test("a handoff is copied part by part, and stays readable where the clipboard is closed", async () => {
  const report = recordedReport();
  const base = report.contexts[report.results[4].contextId];
  const contexts = { first: { ...base, source: "a".repeat(80_000) }, second: { ...base, source: "b".repeat(80_000) } };
  const results = Object.keys(contexts).map((id) => ({ ...report.results[4], contextId: id, reviewId: id }));
  const root = shown({ ...report, contexts, results });
  const copied = [];
  const clipboard = { writeText: async (part) => copied.push(/part \d/.exec(part)[0]) };
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: { clipboard } });
  root.button("Copy candidates for LLM").click();
  const dialog = root.one("section", { "aria-label": "LLM review handoff" });
  const text = dialog.one("textarea");
  assert.ok(text.value.includes("part 1/2"));
  await dialog.button("Copy this part").click();
  assert.equal(dialog.one("p").textContent, "Copied");
  dialog.one("select").enter("1");
  assert.ok(text.value.includes("part 2/2"));
  await dialog.button("Copy this part").click();
  assert.deepEqual(copied, ["part 1", "part 2"]);
  delete navigator.clipboard;
  await dialog.button("Copy this part").click();
  assert.ok(dialog.one("p").textContent.startsWith("Select the text below and copy it."));
  dialog.button("Close").click();
  assert.deepEqual(root.all("textarea"), []);
});

test("a report without checks says how to get some", () => {
  const root = shown({ ...recordedReport(), results: [], contexts: {}, questions: {} });
  assert.ok(root.textContent.includes("No checks in this report"));
  assert.ok(root.textContent.includes("0 results← PreviousPage 1 of 1Next →"));
});

test("no module of the page can turn a text into markup", () => {
  for (const name of ["results", "handoff", "source", "page", "main"]) {
    const source = readFileSync(new URL(`../${name}.mjs`, import.meta.url), "utf8");
    assert.doesNotMatch(source, /innerHTML|outerHTML|insertAdjacentHTML|document\.write|DOMParser|setHTML|\beval\b/, name);
  }
});
