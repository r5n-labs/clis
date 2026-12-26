import { expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ReportApp } from "../src/ReportApp";
import { ResultDetails } from "../src/ResultDetails";
import { ResultsTable } from "../src/ResultsTable";
import type { Report } from "../src/report";
import { DEFAULT_SORT, PAGE_SIZE } from "../src/select-results";
import { recordedReport, required } from "./recorded";

test("React renders categories, filter controls and a bounded first page", () => {
  const report = recordedReport();
  const item = required(report.results[0], "result");
  report.results = Array.from({ length: PAGE_SIZE + 1 }, (_, index) => ({
    ...item,
    reviewId: `review-${index}`,
    target: `Example.value_${index}`,
    line: index + 1,
  }));
  report.summary.questions = report.results.length;
  const html = renderToStaticMarkup(<ReportApp report={report} />);
  expect(html).toContain("Contract");
  expect(html).toContain('aria-label="Check categories"');
  expect(html).toContain('aria-label="Minimum confidence percent"');
  expect(html).toContain('aria-sort="none"');
  expect(html).toContain(`Example.value_${PAGE_SIZE - 1}`);
  expect(html).not.toContain(`Example.value_${PAGE_SIZE}<`);
  expect(html).toContain("Page 1 of 2");
});

test("React renders an empty report", () => {
  const empty: Report = { ...recordedReport(), results: [], contexts: {}, questions: {} };
  expect(renderToStaticMarkup(<ReportApp report={empty} />)).toContain("No checks in this report");
});

test("foreign text in a report is rendered as text", () => {
  const report = recordedReport();
  for (const item of report.results) {
    const context = report.contexts[item.contextId];
    const html = renderToStaticMarkup(<ResultDetails context={context} item={item} report={report} />);
    expect(html).not.toMatch(/<script|<img|<!--/);
  }
  expect(renderToStaticMarkup(<ReportApp report={report} />)).not.toMatch(/<script|<img|<!--/);
});

test.each(["pending", "blocked"])("%s details show instructions, criteria and verdict without an answer", (status) => {
  const report = recordedReport();
  const item = required(
    report.results.find((entry) => entry.status === status),
    status,
  );
  item.verification = required(report.results[0]?.verification, "verdict");
  const context = required(report.contexts[item.contextId], "context");
  for (const given of [report, undefined]) {
    const html = renderToStaticMarkup(<ResultDetails context={context} item={item} report={given} />);
    expect(html).toContain("Does it keep its promise?");
    expect(html).toContain("Read src/a.ts");
    expect(html).toContain("reviewer, v1");
    expect(html).toContain("Planned source · not evaluated");
    expect(html).toContain(status === "blocked" ? "This check could not run" : "Waiting for evaluation");
    if (given) expect(html).toContain("<dt>Problem</dt>");
    for (const absent of [
      "Answer distribution",
      "Concern probability",
      "Not selected as a candidate",
      "Cache fingerprints",
      "Exact source and supporting context supplied for this evaluation.",
    ])
      expect(html).not.toContain(absent);
  }
});

test("a blocked check names the limit that stopped it", () => {
  const item = required(
    recordedReport().results.find((entry) => entry.status === "blocked"),
    "blocked",
  );
  expect(renderToStaticMarkup(<ResultDetails item={item} />)).toContain("The request would exceed 120000 bytes");
});

test("checks with the same name keep rows of their own", () => {
  const results = recordedReport().results.slice(0, 2);
  expect(new Set(results.map((item) => item.target)).size).toBe(1);
  const markup = renderToStaticMarkup(createElement(ResultsTable, { results, sort: DEFAULT_SORT, onSort: () => {} }));
  const keys = [...markup.matchAll(/class="expand-button" type="button" value="([^"]*)"/g)].map((match) => match[1]);
  expect(new Set(keys).size).toBe(2);
});
