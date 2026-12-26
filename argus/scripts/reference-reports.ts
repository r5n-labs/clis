import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { failure, input, inputFile, inputs, loadSource, outcome, plain, type Query, tree } from "./reference-kit";

const HASH_LENGTH = 64;
const VERDICTS_DIRECTORY = "verifications";
const REPORT_REQUESTS = 7;
const REPORT_TIME = "2026-01-02T03:04:05.678Z";

Date.prototype.toISOString = () => REPORT_TIME;

export type Plan = { contexts: unknown[]; items: { context: number; instructions: string }[] };

const hashed = (text: string) => createHash("sha256").update(text).digest("hex");
const planned = (index: number, requests: number) => reported(inputFile(index), requests);

async function reported({ contexts, items, ...plan }: Plan, requests: number) {
  const { reportData } = await loadSource("reports/report-data.ts");
  return reportData(
    {
      ...plan,
      items: items.map(({ context, instructions, ...item }) => ({
        ...item,
        context: contexts[context],
        apiQuestion: { instructions },
      })),
    },
    requests,
  );
}

export async function snapshots(state: string, root: string) {
  const { ReviewSnapshotStore } = await loadSource("verification/ReviewSnapshotStore.ts");
  return new ReviewSnapshotStore({ root, stateDir: join(process.cwd(), state) });
}

const judged = () => judgedPlan(inputFile(0), input(1));

export async function judgedPlan(plan: Plan, verdicts: unknown[]) {
  const { verificationSummary } = await loadSource("reports/verification-summary.ts");
  const report = await reported(plan, REPORT_REQUESTS);
  for (const [index, item] of report.results.entries()) item.verification = verdicts[index];
  report.verificationSummary = verificationSummary(verdicts);
  return report;
}

async function catalogued(report: Awaited<ReturnType<typeof reported>>, id = "", verified = "", verdictFile = "") {
  const { ReviewCatalogue } = await loadSource("reports/ReviewCatalogue.ts");
  report.snapshotId = id;
  if (verdictFile) report.verdictFile = verdictFile;
  return new ReviewCatalogue(report, verified === "true");
}

async function withViewer(nonce: string, script: string, style: string, run: () => Promise<string>) {
  crypto.randomUUID = () => nonce as ReturnType<typeof crypto.randomUUID>;
  return Object.assign(globalThis, { ARGUS_REPORT_SCRIPT: script, ARGUS_REPORT_STYLE: style }) && run();
}

async function reads(): Promise<string[]> {
  const answers: string[] = [];
  for (const [state, root, id] of inputFile(0)) {
    const store = await snapshots(state, root);
    answers.push(
      state,
      outcome(() => store.read(id ?? undefined)),
      outcome(() => store.readIndex(id ?? undefined)),
    );
  }
  return answers;
}

export const reportQueries: Record<string, Query> = {
  "report-data": async () => {
    const { reportIndex } = await loadSource("reports/report-index.ts");
    const { reviewCandidates } = await loadSource("reports/llm.ts");
    const { candidateEntry } = await loadSource("reports/candidates.ts");
    const { reviewQueue } = await loadSource("reports/queues.ts");
    const report = await planned(0, input(1));
    const entries = [false, true].flatMap((all) =>
      reviewCandidates(report, all).map((item: unknown) => candidateEntry(report, item)),
    );
    const queues = report.results.map((item: unknown) => reviewQueue(report, item));
    return [report, reportIndex(report), entries, queues].map((value) => JSON.stringify(value)).join("\n");
  },
  "report-random": async () => {
    const { reportIndex } = await loadSource("reports/report-index.ts");
    const { reviewCandidates } = await loadSource("reports/llm.ts");
    const { reviewQueue } = await loadSource("reports/queues.ts");
    const lines: string[] = [];
    for (const [index, [plan, verdicts]] of inputFile(0).entries()) {
      const report = await judgedPlan(plan, verdicts);
      const texts = [JSON.stringify(report), JSON.stringify(reportIndex(report))];
      const store = await snapshots(`random${index}`, report.root);
      store.save(report, {
        "src/a.ts": "c".repeat(HASH_LENGTH),
        10: "a".repeat(HASH_LENGTH),
        9: "b".repeat(HASH_LENGTH),
      });
      const read = store.read();
      const hashes = [...texts, readFileSync(store.location(report.snapshotId), "utf8"), JSON.stringify(read)].map(
        hashed,
      );
      const counts = [store.readIndex().candidates.length, reviewCandidates(read).length];
      const queues = report.results.map((item: unknown) => reviewQueue(report, item));
      lines.push([...hashes, ...counts, queues.join(" ")].join(" "));
    }
    return lines.join("\n");
  },
  "report-save": async () => {
    const report = await judged();
    const store = await snapshots(inputs[3] ?? "", report.root);
    store.save(report, input(2));
    return `${report.snapshotId}\n${tree(inputs[3] ?? "")}`;
  },
  "report-save-again": async () => {
    const report = await judged();
    const store = await snapshots(inputs[3] ?? "", report.root);
    store.save(report, input(2));
    writeFileSync(store.location(report.snapshotId), "kept");
    store.save(report, input(2));
    return tree(inputs[3] ?? "");
  },
  "report-reads": async () => (await reads()).join("\n"),
  "report-read-hashes": async () =>
    (await reads()).map((text) => (text.startsWith("{") ? hashed(text) : text)).join("\n"),
  "report-imports": async () => {
    const { VerificationStore } = await loadSource("verification/VerificationStore.ts");
    const { reviewCandidates } = await loadSource("reports/llm.ts");
    const state = inputs[1] ?? "";
    const report = await planned(0, REPORT_REQUESTS);
    const store = await snapshots(state, report.root);
    store.save(report, input(4));
    const verdicts = join(state, VERDICTS_DIRECTORY);
    const saved = new VerificationStore(join(process.cwd(), inputs[2] ?? ""), join(process.cwd(), verdicts));
    const imports = inputFile(3).map((text: string) =>
      outcome(() => saved.import(store.resolve(JSON.parse(text)), report)),
    );
    const files = tree(verdicts);
    saved.apply(report);
    const joined = report.results.map((item: { verification: unknown }) => item.verification);
    const [open, all] = [false, true].map((settled) => reviewCandidates(report, settled).length);
    const counts = JSON.stringify(report.verificationSummary);
    return [...imports, files, JSON.stringify(joined), counts, `${open} of ${all}`].join("\n");
  },
  "report-templates": async () => {
    const state = inputs[3] ?? "";
    const report = await judged();
    const store = await snapshots(state, report.root);
    store.save(report, input(2));
    for (const selection of ["candidates", "all-candidates", "all-checks"]) store.saveTemplate(report, selection);
    return `${plain(JSON.stringify(report))}\n${tree(join(state, "reviews"))}`;
  },
  "report-template-list": async () => plain(JSON.stringify((await snapshots(inputs[0] ?? "", "")).templates())),
  "handoff-parts": async () => {
    const catalogue = await catalogued(await judged(), inputs[2], inputs[3], inputs[4]);
    const queues = [undefined, "findings", "context", "documentation"];
    const parts = queues.flatMap((queue) => {
      const { length } = catalogue.batches(queue);
      const numbers = Array.from({ length: length + 2 }, (_, index) => index);
      const whole = !queue && !!inputs[4];
      const shown = (text: string) => (whole || text.startsWith("[") ? text : hashed(JSON.parse(text)));
      return [queue ?? "all", ...numbers.map((number) => shown(outcome(() => catalogue.part(number, queue))))];
    });
    return [...parts, ...input(5).map((id: string) => outcome(() => catalogue.lookup(id)))].join("\n");
  },
  "handoff-batches": async () => {
    const lines: string[] = [];
    for (const plan of inputFile(0)) {
      const catalogue = await catalogued(await reported(plan, REPORT_REQUESTS), inputs[1]);
      const parts = catalogue.parts();
      const batches: unknown[][] = catalogue.batches();
      lines.push(batches.map((items, index) => `${items.length} ${hashed(parts[index])}`).join(" "));
    }
    return lines.join("\n");
  },
  "report-texts": async () => {
    const { runSummary, terminalReport } = await loadSource("reports/terminal.ts");
    const { snapshotSummary } = await loadSource("reports/snapshot-summary.ts");
    const [, id, verified, verdictFile, config, path, base] = inputs;
    const { report } = await catalogued(await planned(0, REPORT_REQUESTS), id, verified, verdictFile);
    const options = { config, path, base, includeVerified: verified === "true" };
    return [terminalReport(report, false), runSummary(report, options), snapshotSummary(report, options)].join(
      "\n---\n",
    );
  },
  "shell-command": async () => (await loadSource("reports/shell.ts")).shellCommand(input(0)),
  "viewer-page": async () => {
    const { htmlReport } = await loadSource("reports/html.ts");
    return withViewer(inputs[2] ?? "", inputs[3] ?? "", inputs[4] ?? "", async () => htmlReport(await judged()));
  },
  "viewer-files": async () => {
    const { writeHtml } = await loadSource("commands/report/shared.ts");
    const [, , nonce = "", script = "", style = "", state = ""] = inputs;
    const nested = join(process.cwd(), state, "a/b/żółć page.html");
    const destinations = [undefined, nested, nested, join(process.cwd(), state, "a"), join(nested, "c.html")];
    return withViewer(nonce, readFileSync(script, "utf8"), readFileSync(style, "utf8"), async () => {
      const report = await judged();
      const written: string[] = [];
      for (const path of destinations)
        written.push(
          await writeHtml(report, join(process.cwd(), state), path).then(
            (made: string) => plain(JSON.stringify(made)),
            failure,
          ),
        );
      const text = tree(state);
      const names = text.split("\n").filter((line) => line.startsWith("--- "));
      const [bundled, styles] = [script, style].map((path) => readFileSync(path, "utf8"));
      const left = text.replaceAll(`${bundled}`.replaceAll("</script", "<\\/script"), "").replaceAll(`${styles}`, "");
      return [...written, ...names, hashed(left)].join("\n").replaceAll(`<dir>/${state}/`, "<dir>/pages/");
    });
  },
};
