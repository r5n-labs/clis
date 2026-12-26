import { existsSync, lstatSync, readdirSync, readFileSync, utimesSync } from "node:fs";
import { join } from "node:path";
import { checkout, plain } from "./reference-kit";
import { judgedPlan, type Plan, snapshots } from "./reference-reports";

type SavedReview = { files: Record<string, string>; plan: Plan; templates: string[]; verdicts: unknown[] };

const LATEST = ".argus/reviews/latest.json";
const PLANNED = join(import.meta.dir, "reference-plan.ts");
const PAGE_NAME = /\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}\.\d{3}Z\.html/g;
const NONCE = /'nonce-([0-9a-f-]{36})'/;
const STYLE = /<style>[\s\S]*?<\/style>/;
const SCRIPT = /(<script nonce="<nonce>">)[\s\S]*<\/script>/;
const LONG_TEXT = 40_000;
const OCTAL_RADIX = 8;
const PERMISSION_BITS = 0o777;

export const namesPages = (text: string) => text.replaceAll(PAGE_NAME, "<time>.html");

export function withSnapshot(text: string): string {
  if (!text.includes("<snapshot>") || !existsSync(LATEST)) return text;
  return text.replaceAll("<snapshot>", JSON.parse(readFileSync(LATEST, "utf8")).snapshotId);
}

export function counted(text: string): string {
  const bytes = Buffer.from(text);
  if (bytes.length <= LONG_TEXT) return text;
  return `<${bytes.length} bytes ${new Bun.CryptoHasher("sha256").update(bytes).digest("hex")}>`;
}

export async function saveReview(state: string, text: string): Promise<void> {
  const { files, plan, templates, verdicts }: SavedReview = JSON.parse(text);
  const report = await judgedPlan(plan, verdicts);
  const store = await snapshots(state, report.root);
  store.save(report, files);
  for (const selection of templates) store.saveTemplate(report, selection);
}

export function dated(path: string, time: string): void {
  utimesSync(path, new Date(time), new Date(time));
}

const mode = (path: string) => (lstatSync(path).mode & PERMISSION_BITS).toString(OCTAL_RADIX);

export function pages(directory: string): string {
  if (!existsSync(directory)) return "nothing";
  const shown = readdirSync(directory)
    .sort()
    .map((name) => {
      const text = plain(readFileSync(join(directory, name), "utf8"));
      const nonce = NONCE.exec(text)?.[1] ?? "no nonce";
      const page = text.replaceAll(nonce, "<nonce>").replace(STYLE, "<style></style>").replace(SCRIPT, "$1</script>");
      return `--- ${namesPages(name)} ${mode(join(directory, name))}\n${page}`;
    });
  return [`${mode(directory)}`, ...shown].join("\n");
}

export const plannedOptions = ["--preload", PLANNED];
export const plannedVariables = (plan: string) => ({ ARGUS_REFERENCE_PLAN: plan, ARGUS_REFERENCE_CHECKOUT: checkout });
