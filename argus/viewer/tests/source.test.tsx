import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { ResultDetails } from "../src/ResultDetails";
import type { ReviewContext } from "../src/report";
import { sourceViews } from "../src/source-files";
import { highlightSource, sourceLanguage } from "../src/syntax/highlight";
import { recordedReport, required } from "./recorded";

function textContent(html: string): string {
  const entities: Record<string, string> = { "&lt;": "<", "&gt;": ">", "&amp;": "&", "&quot;": '"', "&#x27;": "'" };
  return html.replace(/<[^>]+>/g, "").replace(/&(lt|gt|amp|quot|#x27);/g, (entity) => entities[entity] ?? entity);
}

test.each([
  ["script.gd", '## Żółć\nfunc greet(name: String):\n\treturn "<script> & " + name\n'],
  ["translations.po", '# Polish\nmsgid "Hello %s"\nmsgstr "Cześć %s"\n'],
  ["config.json", '{"name": "<img src=x onerror=alert(1)>", "value": 42}'],
  ["app.tsx", 'export const App = () => <div title="sample">Hello</div>;'],
  ["data.tres", '[gd_resource type="Resource" format=3]\n[resource]\nvalue = 42\n'],
  ["example.py", 'def greet(name):\n    return "Hello " + name\n'],
  ["example.php", '<?php echo "Hello " . $name; ?>'],
  ["file.unknown", '</code><script>alert("x")</script>\n	&lt;'],
])("highlighting preserves the exact text of %s and never interprets it as HTML", (path, source) => {
  const html = renderToStaticMarkup(<code>{highlightSource(source, sourceLanguage(path))}</code>);
  expect(textContent(html)).toBe(source);
  expect(html).not.toContain("<script>");
  expect(html).not.toContain("<img");
  if (!path.endsWith(".unknown")) expect(html).toContain('class="token ');
});

test("diff tokens retain Prism aliases for insertion and deletion colours", () => {
  const html = renderToStaticMarkup(<code>{highlightSource("-old\n+new\n", "diff")}</code>);
  expect(html).toContain("deleted-sign deleted");
  expect(html).toContain("inserted-sign inserted");
});

test("details show the evaluated context with its supporting files", () => {
  const report = recordedReport();
  const item = required(report.results[0], "result");
  const context = required(report.contexts[item.contextId], "context");
  const html = renderToStaticMarkup(<ResultDetails context={context} item={item} />);
  for (const title of ["Review context", "Answer distribution", "Evaluation", "Cache fingerprints", "Evaluated source"])
    expect(html).toContain(title);
  for (const { path } of context.related) expect(html).toContain(`Supporting · ${path}`);
  expect(html).toContain('class="token keyword"');
  expect(html).toContain("Exact source and supporting context supplied for this evaluation.");
});

test("translation views retain complete entries, partner catalogues and the full context", () => {
  const context: ReviewContext = {
    language: "Godot project data",
    path: "pl.po",
    source: 'msgid "effect.name"\nmsgstr "Osłona"\n',
    related: [{ path: "en.po", source: 'msgid "effect.name"\nmsgstr "Guarded"\n' }],
    notes: ["A translator note"],
  };
  const views = sourceViews(context, "translations");
  expect(views[0]?.language).toBe("gettext");
  expect(views[0]?.source).toBe(context.source);
  expect(views.find((view) => view.id === "related:en.po")?.source).toBe(context.related[0]?.source);
  expect(JSON.parse(views.find((view) => view.id === "context")?.source ?? "null")).toEqual(context);
});

test("change views expose exact before, after and diff strings without losing the original JSON", () => {
  const change = {
    base: "abc",
    before: "func value():\n    return 1\n",
    after: "func value():\n    return 2\n",
    diff: "-    return 1\n+    return 2\n",
  };
  const context: ReviewContext = {
    language: "GDScript",
    path: "script.gd",
    source: JSON.stringify(change),
    related: [{ path: "before:dependency.gd", source: "pass" }],
  };
  const views = sourceViews(context, "changes");
  expect(views[0]?.source).toBe(context.source);
  expect(views.find((view) => view.id === "before")?.source).toBe(change.before);
  expect(views.find((view) => view.id === "after")?.source).toBe(change.after);
  expect(views.find((view) => view.id === "diff")?.source).toBe(change.diff);
  expect(views.find((view) => view.id === "related:before:dependency.gd")?.language).toBe("gdscript");
});
