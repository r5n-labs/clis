import fs from "node:fs";
import { join } from "node:path";
import { inputFile, inputLines, loadSource, type Query } from "./reference-kit";

type Outcome = { durationMs: number; exitCode: number | null; timedOut: boolean };
type Evidence = Outcome & { name: string; ok: boolean };
type Announced = { evidence: Evidence; label: string; spec: { name: string; run: string; timeoutSeconds: number } };
type Artifact = { criteria: string[]; gate: unknown; path: string; text: string | null };
type Scaffold = { directory: string; id: string; pack: string; title: string };
type Course = {
  changed: string[] | null;
  checks: { expect: string }[];
  config: string;
  directory: string;
  label: string | null;
  revision: string;
  trusted: boolean;
  vars: Record<string, string>;
};
type GateResult = { checks: Evidence[]; details: string[] };

const TASK = "task";
const RUN_DETAILS: [RegExp, string][] = [
  [/ari-base-\w{6}/g, "ari-base-<x>"],
  [/ after \d+\.\d s/g, " after <t> s"],
  [/timed out after \d+ ms/g, "timed out after <t> ms"],
  [/\.ari-[\w-]+\.tmp/g, ".ari-<x>.tmp"],
];

const emptyTier = async () => {
  const { localIndex } = await loadSource("domain/local-echo.ts");
  return { committed: { paths: [], texts: [] }, entries: [], index: localIndex([], []), sources: [] };
};

const settled = (text: string): string =>
  RUN_DETAILS.reduce((shown, [pattern, kept]) => shown.replaceAll(pattern, kept), text);

const said = (error: unknown): string => {
  if (!(error instanceof Error)) throw error;
  return `refused ${JSON.stringify(error.message)}`;
};

async function run(course: Course): Promise<string> {
  const { evaluateRegression } = await loadSource("services/regression.ts");
  const { announcedProgress } = await loadSource("services/evidence.ts");
  const { grantTrust, trustStatus } = await loadSource("services/trust/status.ts");
  const { changedFilesSince } = await loadSource("services/repo.ts");
  const { parseConfig } = await loadSource("domain/config.ts");
  const { stableStringify } = await loadSource("domain/json.ts");
  const root = join(process.cwd(), course.directory);
  const config = parseConfig(JSON.parse(course.config));
  if (course.trusted) grantTrust(root, config, trustStatus(root, config));
  const messages: string[] = [];
  const changedFiles = course.changed ?? (await changedFilesSince(root, course.revision));
  const notify = course.label === null ? undefined : (message: string) => messages.push(message);
  const progress = announcedProgress(course.label ?? "", notify);
  for (const [name, value] of Object.entries(course.vars)) process.env[name] = value.replace("{root}", root);
  const contract = { checks: course.checks, criteria: [], id: TASK };
  const answer = await evaluateRegression({ base: course.revision, changedFiles, config, contract, progress, root })
    .then((result: GateResult) => {
      const checks = result.checks.map((check) => ({ ...check, durationMs: 0 }));
      return `ok ${JSON.stringify(JSON.parse(stableStringify({ ...result, checks })))}`;
    })
    .catch((error: { _tag?: string }) => (error._tag === "ConfigNotTrusted" ? "refused untrusted" : said(error)));
  for (const name of Object.keys(course.vars)) delete process.env[name];
  return [answer, ...messages.map((message) => JSON.stringify(message))].join("\n");
}

export const gateQueries: Record<string, Query> = {
  "announced-checks": async () => {
    const { announcedProgress, checkRun, describeCheck } = await loadSource("services/evidence.ts");
    return inputLines<Announced>(({ evidence, label, spec }) => {
      const messages: string[] = [];
      const progress = announcedProgress(label, (message: string) => messages.push(message));
      progress.started(spec);
      progress.finished(evidence);
      return JSON.stringify([describeCheck(evidence), checkRun(evidence), messages]);
    });
  },
  "artifact-messages": async () => {
    const { committableFileMessages } = await loadSource("services/privacy-guard.ts");
    const tier = await emptyTier();
    return inputLines<Artifact>(({ path, text }) => JSON.stringify(committableFileMessages(path, text ?? "", tier)));
  },
  "artifact-results": async () => {
    const { artifactResult, isStructured, textArtifact } = await loadSource("services/artifact-gate.ts");
    const tiers = [null, await emptyTier()];
    return inputLines<Artifact>(({ criteria, gate, path, text }) => {
      const contract = { criteria: criteria.map((id) => ({ checks: [], id, text: id })), id: TASK };
      const file = text === null ? null : textArtifact(text);
      const results = tiers.map((tier) => artifactResult({ contract, file, gate, path, tier }));
      return JSON.stringify([isStructured(gate), ...results]);
    });
  },
  "design-scaffolds": async () => {
    const { scaffoldDesigns } = await loadSource("services/design-scaffold.ts");
    const { parsePack } = await loadSource("domain/packs.ts");
    const [cases, files] = JSON.parse(inputFile(0)) as [Scaffold[], string];
    const lines = cases.map(({ directory, id, pack, title }) => {
      const root = join(process.cwd(), directory);
      try {
        return `ok ${JSON.stringify(scaffoldDesigns(root, parsePack(pack), id, title))}`;
      } catch (error) {
        const hint = error instanceof Error && "hint" in error ? ` | ${JSON.stringify(error.hint)}` : "";
        return `${said(error)}${hint}`.replaceAll(join(process.cwd(), "typescript"), "<dir>");
      }
    });
    const made = Bun.spawnSync(["sh", "-c", files], { cwd: join(process.cwd(), "typescript") });
    return settled([...lines, made.stdout.toString()].join("\n"));
  },
  regressions: async () => {
    const [courses, aftermath] = JSON.parse(inputFile(0)) as [Course[], string];
    const log = join(process.cwd(), "git.log");
    const lines: string[] = [];
    for (const course of courses) {
      fs.rmSync(log, { force: true });
      lines.push(`# ${course.directory.split("/")[1]}`, await run(course));
      lines.push(fs.existsSync(log) ? fs.readFileSync(log, "utf8") : "");
      const root = join(process.cwd(), course.directory);
      const after = Bun.spawnSync(["sh", "-euc", aftermath], { cwd: root, stderr: "inherit" });
      lines.push(after.stdout.toString());
    }
    const left = fs.readdirSync(process.cwd()).filter((name) => name.startsWith("ari-base-"));
    const text = [...lines, `left ${left.length}`].join("\n");
    return settled(text.replaceAll(join(process.cwd(), "typescript"), "<dir>").replaceAll(process.cwd(), "<home>"));
  },
};
