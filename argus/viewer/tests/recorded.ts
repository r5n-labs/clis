import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Report } from "../src/report";

const RECORDING = join(import.meta.dir, "../../fixtures/typescript/report-html.txt");
const EMBEDDED = /<script id="argus-report-data" type="application\/json">([\s\S]*?)<\/script>/;

export const PAGE_SCRIPT = "/* script */";

export function recordedPage(name: string): string {
  const page = readFileSync(RECORDING, "utf8")
    .split(/^=== /m)
    .find((part) => part.startsWith(`${name}\n`));
  if (!page) throw new Error(`${RECORDING} has no page ${name}`);
  return page.slice(name.length + 1).trimEnd();
}

export function embeddedReport(page: string): Report {
  return JSON.parse(EMBEDDED.exec(page)?.[1] ?? "null");
}

export const recordedReport = (): Report => embeddedReport(recordedPage("page"));

export function required<T>(value: T | null | undefined, name: string): T {
  if (value === null || value === undefined) throw new Error(`Missing ${name}`);
  return value;
}
