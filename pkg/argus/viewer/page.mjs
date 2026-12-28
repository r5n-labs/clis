import { handoffParts, reviewCandidates } from "./handoff.mjs";
import {
  confidence,
  DEFAULT_FILTERS,
  DEFAULT_SORT,
  isReviewCandidate,
  label,
  nextSort,
  PAGE_SIZE,
  pageOf,
  selectResults,
  shareOf,
} from "./results.mjs";
import { sourceTokens, sourceViews } from "./source.mjs";

const CARDS = [
  ["review", "Needs review", "Outstanding findings and context checks", "↗"],
  ["checked", "Checked", "Saved evaluations available", "✓"],
  ["pending", "Pending", "Waiting for an evaluation", "◷"],
  ["blocked", "Blocked", "Context exceeds the request limit", "⊘"],
];
const STATUSES = [
  ["all", "All statuses"],
  ["review", "Needs review"],
  ["flagged", "Flagged"],
  ["checked", "Checked"],
  ["pending", "Pending"],
  ["blocked", "Blocked"],
];
const COLUMNS = [
  ["target", "Target"],
  ["path", "Location"],
  ["question", "Check"],
  ["answer", "Result"],
  ["confidence", "Confidence"],
  ["status", "Status"],
];
const COPY_HINT = "Paste into your coding agent. Source, questions and evidence are included.";
const COPY_REFUSED = "Select the text below and copy it. Clipboard access is unavailable in this browser.";

/**
 * Makes an element. Texts of a report are foreign, so they reach the page only here: a child that is no
 * element becomes text, and an attribute gets its value as it is. `undefined` leaves either out.
 */
function make(name, attributes, ...children) {
  const element = document.createElement(name);
  for (const [key, value] of Object.entries(attributes ?? {})) {
    if (value !== undefined) element.setAttribute(key, value);
  }
  element.append(...children.filter((child) => child !== undefined));
  return element;
}

function button(attributes, onClick, ...children) {
  const element = make("button", { type: "button", ...attributes }, ...children);
  element.addEventListener("click", onClick);
  return element;
}

const hidden = (text, attributes) => make("span", { "aria-hidden": "true", ...attributes }, text);
const options = (entries) => entries.map(([value, text]) => make("option", { value }, text));
const definition = (term, ...description) => make("div", {}, make("dt", {}, term), make("dd", {}, ...description));

/** Changes a text only when it differs, so a screen reader hears no news where there is none. */
function setText(element, text) {
  if (element.textContent !== text) element.textContent = text;
}

/** Shows `report` in `root`, instead of what is there. */
export function showReport(root, report) {
  const state = { filters: DEFAULT_FILTERS, sort: DEFAULT_SORT, page: 0, results: [] };
  let search;

  const change = (next) => {
    Object.assign(state, { page: 0 }, next);
    draw();
  };
  const filterBy = (filters) => change({ filters: { ...state.filters, ...filters } });
  const reset = () => change({ filters: DEFAULT_FILTERS, sort: DEFAULT_SORT });

  const cards = summaryCards(report, (status) => filterBy({ status }));
  const categories = categoryTabs(report, (category) => filterBy({ category }));
  const filters = filterFields(report, filterBy, searchFor);
  const count = make("span");
  const order = make("span");
  const table = resultsTable(report, (key) => change({ sort: nextSort(state.sort, key) }));
  const empty = emptyState(report.results.length > 0, reset);
  const pages = pagination((step) => change({ page: state.page + step }));
  let list = table.element;

  /** Typing stays quick in a long report: the list follows when no further key waits. */
  function searchFor(text) {
    Object.assign(state, { filters: { ...state.filters, search: text }, page: 0 });
    setText(count, `${state.results.length.toLocaleString()} matching checks · Updating…`);
    clearTimeout(search);
    search = setTimeout(() => change({}));
  }

  function draw() {
    clearTimeout(search);
    state.results = selectResults(report.results, state.filters, state.sort, report.questions);
    const { page, pageCount, items } = pageOf(state.results, state.page);
    state.page = page;
    cards.draw(state.filters.status);
    categories.draw(state.filters.category);
    filters.draw(state.filters);
    setText(count, `${state.results.length.toLocaleString()} matching checks`);
    setText(order, orderText(state.sort));
    table.draw(items, state.sort);
    const next = items.length ? table.element : empty;
    if (next !== list) list.replaceWith(next);
    list = next;
    pages.draw(page, pageCount, state.results.length);
  }

  const results = make(
    "section",
    { "aria-label": "Review results", class: "results-panel" },
    make(
      "div",
      { class: "panel-heading" },
      make("div", {}, make("h2", {}, "Review results"), ...resultsNotes(report)),
      copyReview("Copy candidates for LLM", () => handoffParts(report)),
      copyReview("Copy filtered checks", () => handoffParts(report, state.results)),
      button({ class: "reset-button" }, reset, "Reset view ", hidden("↺")),
    ),
    categories.element,
    filters.element,
    make("div", { "aria-live": "polite", class: "results-count", role: "status" }, count, order),
    list,
    pages.element,
  );
  draw();
  root.replaceChildren(
    make(
      "div",
      { class: "report-shell" },
      topBar(),
      make("main", { id: "report" }, heading(report), cards.element, results, footer(report)),
    ),
  );
}

function topBar() {
  return make(
    "header",
    { class: "topbar" },
    make(
      "a",
      { "aria-label": "Argus report", class: "brand", href: "#report" },
      hidden("◉", { class: "brand-mark" }),
      "ARGUS",
      make("span", { class: "brand-divider" }),
      "REVIEW REPORT",
    ),
    make("span", { class: "snapshot-label" }, hidden(""), "Offline snapshot"),
  );
}

function heading(report) {
  const project = report.root.split(/[\\/]/).filter(Boolean).at(-1) ?? report.root;
  return make(
    "section",
    { class: "report-heading" },
    make(
      "div",
      {},
      make("p", { class: "eyebrow" }, "PROJECT REVIEW"),
      make("h1", {}, project),
      make("p", { class: "project-path" }, report.root),
    ),
    make(
      "div",
      { class: "report-metadata" },
      make("span", {}, report.model),
      make("time", { datetime: report.generatedAt }, new Date(report.generatedAt).toLocaleString()),
    ),
  );
}

function footer(report) {
  const date = new Date(report.generatedAt).toLocaleDateString();
  return make(
    "footer",
    { class: "report-footer" },
    make("span", {}, "ARGUS ", hidden("/"), " Candidates for evidence-backed review"),
    make("span", {}, `Generated ${date} · All data stays in this file`),
  );
}

function summaryCards(report, onChange) {
  const counts = { ...report.summary, review: reviewCandidates(report).length };
  const cards = CARDS.map(([status, title, description, icon]) =>
    button(
      { class: `summary-card summary-${status === "review" ? "flagged" : status}`, value: status },
      () => onChange(status),
      make("span", {}, title, hidden(icon)),
      make("strong", {}, counts[status].toLocaleString()),
      make("small", {}, description),
    ),
  );
  return {
    element: make("section", { "aria-label": "Review summary", class: "summary-grid" }, ...cards),
    draw: (status) => press(cards, status),
  };
}

function categoryTabs(report, onChange) {
  const counts = new Map();
  for (const { question } of report.results) counts.set(question, (counts.get(question) ?? 0) + 1);
  const tab = (value, title, count) =>
    button({ value }, () => onChange(value), `${title} `, make("span", {}, count.toLocaleString()));
  const tabs = [
    tab("", "All checks", report.summary.questions),
    ...[...counts.keys()].sort().map((id) => tab(id, label(id), counts.get(id))),
  ];
  return {
    element: make("nav", { "aria-label": "Check categories", class: "categories" }, ...tabs),
    draw: (category) => press(tabs, category),
  };
}

function press(buttons, value) {
  for (const element of buttons) element.setAttribute("aria-pressed", String(element.value === value));
}

function filterFields(report, onChange, onSearch) {
  const groups = distinct(report.results.map((item) => item.group));
  const answers = distinct(report.results.flatMap((item) => item.evaluation?.answer.choice ?? []));
  const labelled = (values) => values.map((value) => [value, label(value)]);

  const search = make("input", { name: "search", placeholder: "Search methods, files or results…", type: "search" });
  search.addEventListener("input", () => onSearch(search.value));
  const select = (name, title, entries) => {
    const element = make("select", { "aria-label": title, name }, ...options(entries));
    element.addEventListener("change", () => onChange({ [name]: element.value }));
    return element;
  };
  const status = select("status", "Status", STATUSES);
  const group = select("group", "Target type", [["", "All target types"], ...labelled(groups)]);
  const answer = select("answer", "Result", [["", "All results"], ...labelled(answers)]);
  const percent = make("input", {
    "aria-label": "Minimum confidence percent",
    max: "100",
    min: "0",
    name: "confidence",
    type: "number",
  });
  percent.addEventListener("input", () => onChange({ minConfidence: shareOf(percent.value) }));

  const titled = (title, element) => make("label", {}, make("span", { class: "sr-only" }, title), element);
  return {
    element: make(
      "div",
      { class: "filters" },
      make(
        "label",
        { class: "search-field" },
        make("span", { class: "sr-only" }, "Search results"),
        hidden("⌕"),
        search,
      ),
      titled("Status", status),
      titled("Target type", group),
      titled("Result", answer),
      make("label", { class: "confidence-filter" }, "Min. confidence", percent, make("span", {}, "%")),
    ),
    draw(filters) {
      if (search.value !== filters.search) search.value = filters.search;
      status.value = filters.status;
      group.value = filters.group;
      answer.value = filters.answer;
      const shown = Math.round(filters.minConfidence * 100);
      if (percent.value === "" || Number(percent.value) !== shown) percent.value = String(shown);
    },
  };
}

function distinct(values) {
  return [...new Set(values)].sort();
}

function resultsNotes({ summary, verificationSummary: verified }) {
  const { questions, targets, files } = summary;
  const checks = `${questions.toLocaleString()} checks across ${targets.toLocaleString()} targets`;
  const notes = [`${checks} in ${files.toLocaleString()} files`];
  if (verified.total > 0)
    notes.push(
      `Verified: ${verified.confirmed} confirmed · ${verified.falsePositives} false positives · ${verified.deferred} deferred · ${verified.uncertain} uncertain`,
    );
  return notes.map((note) => make("p", {}, note));
}

function orderText({ key, direction }) {
  if (key === "priority") return "Needs review first";
  return `Sorted by ${label(key).toLowerCase()} · ${direction === "asc" ? "ascending" : "descending"}`;
}

function pagination(onStep) {
  const range = make("span");
  const place = make("span");
  const previous = button({ value: "-1" }, () => onStep(-1), "← Previous");
  const next = button({ value: "1" }, () => onStep(1), "Next →");
  return {
    element: make(
      "footer",
      { class: "pagination" },
      range,
      make("div", { class: "pagination-controls" }, previous, place, next),
    ),
    draw(page, pageCount, total) {
      const offset = page * PAGE_SIZE;
      const last = Math.min(offset + PAGE_SIZE, total);
      const shown = `${(offset + 1).toLocaleString()}–${last.toLocaleString()} of ${total.toLocaleString()}`;
      setText(range, total ? shown : "0 results");
      setText(place, `Page ${page + 1} of ${pageCount}`);
      previous.disabled = page === 0;
      next.disabled = page + 1 >= pageCount;
    },
  };
}

function emptyState(hasChecks, onReset) {
  return make(
    "div",
    { class: "empty-state" },
    hidden("◎"),
    make("h3", {}, hasChecks ? "No matching checks" : "No checks in this report"),
    make(
      "p",
      {},
      hasChecks
        ? "Try a different search or clear the filters."
        : "Add review questions to your Argus configuration to get started.",
    ),
    hasChecks ? button({ class: "reset-button" }, onReset, "Clear filters") : undefined,
  );
}

/**
 * The table of one page of checks, of which one at a time shows its details. A row that stays on the
 * page keeps its elements, and with them the source that a person chose there.
 */
function resultsTable(report, onSort) {
  const headings = COLUMNS.map(([key, title]) => {
    const mark = hidden("", { class: "sort-indicator" });
    const cell = make("th", { scope: "col" }, button({ value: key }, () => onSort(key), title, mark));
    return { key, mark, cell };
  });
  const details = make("th", { scope: "col" }, make("span", { class: "sr-only" }, "Details"));
  const body = make("tbody");
  const table = make("table", {}, make("thead", {}, make("tr", {}, ...headings.map(({ cell }) => cell), details)), body);
  let rows = new Map();
  let expanded;

  const toggle = (id) => {
    rows.get(expanded)?.close();
    expanded = expanded === id ? undefined : id;
    rows.get(expanded)?.open();
  };
  const rowOf = (item) => {
    const row = resultRow(item, report, () => toggle(item.reviewId));
    if (expanded === item.reviewId) row.open();
    return row;
  };
  return {
    element: make("div", { class: "table-scroll" }, table),
    draw(items, sort) {
      for (const { key, mark, cell } of headings) {
        const direction = sort.key === key ? sort.direction : undefined;
        cell.setAttribute("aria-sort", { asc: "ascending", desc: "descending" }[direction] ?? "none");
        setText(mark, { asc: "↑", desc: "↓" }[direction] ?? "↕");
      }
      if (!items.length) expanded = undefined;
      rows = new Map(items.map((item) => [item.reviewId, rows.get(item.reviewId) ?? rowOf(item)]));
      body.replaceChildren(...[...rows.values()].flatMap((row) => row.elements()));
    },
  };
}

function resultRow(item, report, onToggle) {
  const answer = item.evaluation?.answer;
  const needsReview = isReviewCandidate(item, report.questions);
  const state = needsReview ? "Needs review" : label(item.status);
  const toggle = button(
    {
      "aria-expanded": "false",
      "aria-label": `Details for ${item.target}, ${item.question}`,
      class: "expand-button",
      value: item.reviewId,
    },
    onToggle,
    "+",
  );
  const row = make(
    "tr",
    {},
    make(
      "td",
      { class: "target-cell" },
      make("code", {}, item.target),
      make("span", { class: "target-group" }, label(item.group)),
    ),
    make("td", { class: "path-cell" }, make("span", {}, item.path), make("small", {}, `Line ${item.line}`)),
    make("td", {}, label(item.question)),
    make(
      "td",
      {},
      make("span", { class: item.flagged ? "answer answer-flagged" : "answer" }, answer ? label(answer.choice) : "—"),
    ),
    make("td", { class: "confidence-cell" }, confidence(answer?.confidence)),
    make(
      "td",
      {},
      make(
        "span",
        { class: `status status-${needsReview ? "flagged" : item.status}` },
        hidden(""),
        item.verification ? label(item.verification.verdict) : state,
      ),
    ),
    make("td", {}, toggle),
  );
  let details;
  const show = (open) => {
    row.setAttribute("class", open ? "expanded-row" : "");
    toggle.setAttribute("aria-expanded", String(open));
    setText(toggle, open ? "−" : "+");
  };
  return {
    elements: () => (details ? [row, details] : [row]),
    open() {
      show(true);
      const cell = make("td", { class: "detail-cell", colspan: "7" }, resultDetails(item, report));
      details = make("tr", {}, cell);
      row.after(details);
    },
    close() {
      show(false);
      details.remove();
      details = undefined;
    },
  };
}

/** All that a report knows about one check. */
function resultDetails(item, report) {
  return make(
    "div",
    { class: "result-details" },
    reviewQuestion(item, report),
    reviewContext(item.contextReview),
    ...(item.evaluation ? evaluationSections(item, item.evaluation) : [missingEvaluation(item)]),
    evaluatedSource(item, report.contexts[item.contextId]),
  );
}

function reviewQuestion(item, report) {
  const criteria = Object.entries(report.questions[item.definitionId]?.criteria ?? {});
  const { evaluation, verification } = item;
  const section = make(
    "section",
    { class: "review-question" },
    copyReview("Copy for LLM", () => handoffParts(report, [item])),
    make("h3", {}, "Review question"),
    make("p", {}, item.instructions),
    make("dl", {}, ...criteria.map(([choice, description]) => definition(label(choice), description))),
  );
  if (evaluation) {
    const reason = item.selectionReason ?? "Not selected as a candidate";
    section.append(make("p", {}, `${reason} · Concern probability: ${confidence(item.concernProbability)}`));
  }
  if (verification) {
    const { verdict, rationale, reviewer } = verification;
    const by = `${reviewer.model}, ${reviewer.promptVersion}`;
    section.append(make("p", {}, `Verified: ${label(verdict)} — ${rationale} (${by})`));
  }
  return section;
}

function reviewContext(context) {
  if (!context) return undefined;
  const { expanded, note, notes, unresolved } = context;
  const section = make(
    "section",
    {},
    make("h3", {}, "Review context"),
    make("p", {}, `${expanded ? "Expanded review" : "Initial review"}${note ? `: ${note}` : ""}`),
    ...notes.map((text) => make("p", {}, text)),
  );
  if (unresolved.length)
    section.append(
      make(
        "details",
        {},
        make("summary", {}, "Static analysis gaps"),
        make("p", {}, "These are limits of the supplied evidence, not confirmed defects or missing documentation."),
        ...unresolved.map(({ path, expressions }) =>
          make("div", {}, make("strong", {}, path), make("pre", {}, expressions.join("\n"))),
        ),
      ),
    );
  return section;
}

function evaluationSections(item, evaluation) {
  const probabilities = Object.entries(evaluation.answer.probabilities).sort(([, a], [, b]) => b - a);
  const code = (text) => make("code", {}, text);
  return [
    make(
      "section",
      {},
      make("h3", {}, "Answer distribution"),
      make(
        "div",
        { class: "probabilities" },
        ...probabilities.map(([choice, value]) =>
          make(
            "div",
            { class: "probability" },
            make("span", {}, label(choice)),
            make("progress", { "aria-label": `${label(choice)} probability`, max: "1", value: String(value) }),
            make("strong", {}, confidence(value)),
          ),
        ),
      ),
      make(
        "p",
        { class: "detail-note" },
        "The review model returns classifications and probabilities. This answer does not include a written explanation.",
      ),
    ),
    make(
      "section",
      {},
      make("h3", {}, "Evaluation"),
      make(
        "dl",
        {},
        definition("Model", evaluation.model),
        definition("Evaluated", new Date(evaluation.evaluatedAt).toLocaleString()),
        definition("Question", code(item.question)),
      ),
      make(
        "details",
        { class: "provenance" },
        make("summary", {}, "Cache fingerprints"),
        make(
          "dl",
          {},
          definition("Input", code(item.inputHash)),
          definition("Question", code(item.questionHash)),
          definition("Request", code(evaluation.requestId)),
        ),
      ),
    ),
  ];
}

function missingEvaluation(item) {
  return make(
    "section",
    {},
    make("h3", {}, item.status === "blocked" ? "This check could not run" : "Waiting for evaluation"),
    make(
      "p",
      {},
      item.reason ?? "There is no cached answer for this source and question. Run Argus to evaluate pending checks.",
    ),
  );
}

function evaluatedSource(item, context) {
  const title = make("h3", {}, item.evaluation ? "Evaluated source" : "Planned source · not evaluated");
  if (!context)
    return make(
      "section",
      { class: "evaluated-source" },
      title,
      make("p", {}, "Source was not embedded in this report. Regenerate it to include the review context."),
    );
  const views = sourceViews(context, item.group);
  const id = `source-${item.reviewId}`;
  const select = make("select", { id }, ...options(views.map((view) => [view.id, view.label])));
  const language = make("span", { class: "source-language" });
  const code = make("code");
  const show = (view) => {
    select.value = view.id;
    setText(language, view.language);
    code.replaceChildren();
    appendTokens(code, sourceTokens(view.source, view.language));
  };
  const viewOf = (wanted) => views.find((view) => view.id === wanted) ?? views[0];
  select.addEventListener("change", () => show(viewOf(select.value)));
  show(viewOf(item.group === "changes" ? "after" : "primary"));
  return make(
    "section",
    { class: "evaluated-source" },
    title,
    make(
      "p",
      {},
      item.evaluation
        ? "Exact source and supporting context supplied for this evaluation."
        : "Context prepared for this check; it has not been evaluated.",
    ),
    make(
      "div",
      { class: "source-viewer" },
      make("div", { class: "source-toolbar" }, make("label", { for: id }, "Source"), select, language),
      make("pre", { class: "source-code" }, code),
    ),
  );
}

function appendTokens(parent, stream) {
  if (typeof stream === "string") {
    parent.append(stream);
    return;
  }
  if (Array.isArray(stream)) {
    for (const token of stream) appendTokens(parent, token);
    return;
  }
  const span = make("span", { class: ["token", stream.type, ...[stream.alias ?? []].flat()].join(" ") });
  appendTokens(span, stream.content);
  parent.append(span);
}

/** A button that opens the texts of `partsOf` over the page, one at a time, to copy them. */
function copyReview(title, partsOf) {
  const box = make("div", { class: "llm-export" });
  let dialog;
  const close = () => {
    dialog?.remove();
    dialog = undefined;
  };
  const open = () => {
    close();
    dialog = copyDialog(partsOf(), close);
    box.append(dialog);
  };
  box.append(button({ class: "reset-button" }, open, title));
  return box;
}

function copyDialog(parts, onClose) {
  const names = parts.map((_, index) => [String(index), `${index + 1} / ${parts.length}`]);
  const select = make("select", {}, ...options(names));
  const message = make("p", { role: "status" }, COPY_HINT);
  const text = make("textarea", { "aria-label": "Copyable LLM report", readonly: "" });
  const chosen = () => parts[Number(select.value)];
  text.value = chosen();
  text.addEventListener("focus", () => text.select());
  select.addEventListener("change", () => {
    text.value = chosen();
    setText(message, COPY_HINT);
  });
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(chosen());
      setText(message, "Copied");
    } catch {
      setText(message, COPY_REFUSED);
    }
  };
  return make(
    "section",
    { "aria-label": "LLM review handoff", class: "llm-dialog" },
    make(
      "div",
      { class: "llm-toolbar" },
      make("strong", {}, "LLM review handoff"),
      make("label", {}, "Part ", select),
      button({ class: "reset-button" }, copy, "Copy this part"),
      button({ class: "reset-button" }, onClose, "Close"),
    ),
    message,
    text,
  );
}
