import { createHash } from "node:crypto";
import { type EchoCase, echoCases } from "./echo-texts";
import { random } from "./pattern-texts";
import { inputLines, inputs, loadSource, outcome, type Query } from "./reference-kit";

type Span = { end: number; start: number };
type Match = { kind: string; span: Span; token: string | null };
type Findings = {
  cited: { id: string; span: Span }[];
  copies: string[];
  echoes: { entry: string; kind: string; matches: Match[]; token: string | null }[];
  folded: string;
  text: string;
};

type Json = Record<string, unknown>;
type Step = { args: unknown; entries: EchoCase["entries"]; name: string; record: Json };
type Redact = (text: string) => string;

const DIGEST_LENGTH = 8;
const BUDGET = 3;
const STAGES = 2;
const LATER = "2026-11-29T11:00:00.000Z";
const LEAD = /[\ud800-\udbff]/;
const TRAIL = /[\udc00-\udfff]/;

const echo = () => loadSource("domain/local-echo.ts");
const digest = (text: string) => createHash("sha256").update(text).digest("hex").slice(0, DIGEST_LENGTH);

const insidePair = (text: string, at: number) => LEAD.test(text[at - 1] ?? "") && TRAIL.test(text[at] ?? "");

function wholeCharacters(found: Findings): Findings {
  const whole = ({ end, start }: Span): Span => ({
    end: insidePair(found.folded, end) ? end + 1 : Math.min(end, found.folded.length),
    start: insidePair(found.folded, start) ? start - 1 : Math.min(start, found.folded.length),
  });
  return {
    ...found,
    cited: found.cited.map((cited) => ({ ...cited, span: whole(cited.span) })),
    echoes: found.echoes.map((one) => ({
      ...one,
      matches: one.matches.map((match) => ({ ...match, span: whole(match.span) })),
    })),
  };
}

function shown({ cited, copies, echoes, folded }: Findings): string {
  const bytes = (at: number) => Buffer.byteLength(folded.slice(0, at));
  const place = ({ end, start }: Span) => `${bytes(start)}-${bytes(end)}`;
  const echoed = echoes.map(({ entry, kind, matches, token }) => {
    const all = matches.map((match) => `${match.kind}/${match.token ?? "-"}@${place(match.span)}`);
    return `${entry}:${kind}/${token ?? "-"}[${all.join(",")}]`;
  });
  const ids = cited.map(({ id, span }) => `${id}@${place(span)}`);
  return `cited ${ids.join(",") || "-"} copies ${copies.join(",") || "-"} echoes ${echoed.join(" ") || "-"}`;
}

async function answers(): Promise<(given: EchoCase) => string[]> {
  const { addedFindings, distinctiveTokens, findLocal, localIndex, redactFound, uniqueIds } = await echo();
  return ({ before, committed, entries, own, text }) => {
    const index = localIndex(entries, committed);
    const find = (asked: string) => wholeCharacters(findLocal(asked, index, own ?? undefined));
    const found = find(text);
    const tokens = distinctiveTokens(text).map(
      ({ kind, value }: { kind: string; value: string }) => `${kind} ${value}`,
    );
    return [
      JSON.stringify(tokens),
      shown(found),
      uniqueIds(found.cited).join(",") || "-",
      JSON.stringify(redactFound(found)),
      before === null ? "-" : shown(addedFindings(found, find(before))),
    ];
  };
}

async function redactedStep(): Promise<(step: Step) => Json> {
  const { findLocal, localIndex, redactFound } = await echo();
  const { withoutLocalIds } = await loadSource("domain/quote.ts");
  const { block, recordFailure, recordStageSuccess, recordWaiting, withPrivateRedaction } =
    await loadSource("domain/record.ts");
  return ({ args, entries, name, record }) => {
    const index = localIndex(entries, []);
    const local: Redact =
      entries.length === 0 ? withoutLocalIds : (text) => withoutLocalIds(redactFound(findLocal(text, index)));
    const redact: Redact = withPrivateRedaction(local);
    if (name === "failure") return recordFailure(record, args, BUDGET, redact);
    if (name === "waiting") return recordWaiting(record, args, redact);
    if (name === "success") return recordStageSuccess(record, args, STAGES, {}, redact);
    return block(record, args, LATER, "run", redact);
  };
}

function changes(before: Json, after: Json): Json {
  return Object.fromEntries(
    Object.entries(after).filter(([key, value]) => JSON.stringify(value) !== JSON.stringify(before[key])),
  );
}

export const echoQueries: Record<string, Query> = {
  "echo-cases": async () => {
    const answer = await answers();
    return inputLines((given: EchoCase) => answer(given).join(" | "));
  },
  "echo-made": async () => {
    const make = echoCases(random(Number(inputs[0])));
    const answer = await answers();
    return Array.from({ length: Number(inputs[1]) }, () => {
      const given = make();
      return `${Buffer.from(JSON.stringify(given)).toString("hex")} ${answer(given).map(digest).join(" ")}`;
    }).join("\n");
  },
  "redacted-records": async () => {
    const take = await redactedStep();
    const shown = (step: Step) => outcome(() => changes(step.record, take(step)));
    return inputLines(inputs[1] === "digest" ? (step: Step) => digest(shown(step)) : shown);
  },
};
