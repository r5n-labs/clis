import { createHash } from "node:crypto";
import { join } from "node:path";
import { input, inputLines, loadSource, plain, type Query } from "./reference-kit";
import { answered } from "./reference-store";

type Reading = [id: string, count: number];
type Naming = [at: string, newest: string | null, taken: string[]];
type Event = { at: string };

const HALF_PAIR = "\\ud800";

export const journalQueries: Record<string, Query> = {
  "journal-lines": async () => {
    const { journalBatches, journalTail } = await loadSource("services/journal.ts");
    const { stableStringify } = await loadSource("domain/json.ts");
    const state = join(process.cwd(), "state");
    const digest = (events: Event[]): string =>
      createHash("sha256").update(stableStringify(events).replaceAll(HALF_PAIR, "\ufffd")).digest("hex").slice(0, 16);
    const show = (events: Event[]): string =>
      `${events.length} ${events[0]?.at ?? ""} ${events.at(-1)?.at ?? ""} ${digest(events)}`;
    const lines: string[] = [];
    for (const [id, count] of input(0) as Reading[]) {
      const tail = await answered(() => show(journalTail(state, id, count)));
      const batches = count === 0 ? await answered(() => [...journalBatches(state, id)].map(show)) : "";
      lines.push(`${id} ${count}`, tail, batches);
    }
    return plain(lines.join("\n"));
  },
  "ledger-names": async () => {
    const files = await loadSource("services/ledger-files.ts");
    return inputLines(([at, newest, taken]: Naming) => {
      const free = (id: string): boolean => taken.includes(id);
      const ids = [at, ...(newest === null ? [] : [newest]), ...taken];
      const order = ids.map((left) => ids.map((right) => Math.sign(files.compareTimestampIds(left, right))));
      const next = files.nextTimestampIdAfter(at, newest ?? undefined, free);
      return JSON.stringify([files.nextTimestampId(at, free), next, ids.map(files.isTimestampId), order]);
    });
  },
};
