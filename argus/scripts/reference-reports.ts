import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { input, inputFile, inputs, loadSource, outcome, type Query, tree } from "./reference-kit";

const REPORT_REQUESTS = 7;
const REPORT_TIME = "2026-01-02T03:04:05.678Z";

Date.prototype.toISOString = () => REPORT_TIME;

async function planned(index: number, requests: number) {
  const { reportData } = await loadSource("reports/report-data.ts");
  const { contexts, items, ...plan } = inputFile(index);
  return reportData(
    {
      ...plan,
      items: items.map(({ context, instructions, ...item }: { context: number; instructions: string }) => ({
        ...item,
        context: contexts[context],
        apiQuestion: { instructions },
      })),
    },
    requests,
  );
}

async function snapshots(state: string, root: string) {
  const { ReviewSnapshotStore } = await loadSource("verification/ReviewSnapshotStore.ts");
  return new ReviewSnapshotStore({ root, stateDir: join(process.cwd(), state) });
}

async function judged() {
  const { verificationSummary } = await loadSource("reports/verification-summary.ts");
  const report = await planned(0, REPORT_REQUESTS);
  const verdicts = input(1);
  for (const [index, item] of report.results.entries()) item.verification = verdicts[index];
  report.verificationSummary = verificationSummary(verdicts);
  return report;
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
  "report-reads": async () => {
    const answers: string[] = [];
    for (const [state, root, id] of input(0)) {
      const store = await snapshots(state, root);
      answers.push(
        outcome(() => store.read(id ?? undefined)),
        outcome(() => store.readIndex(id ?? undefined)),
      );
    }
    return answers.join("\n");
  },
};
