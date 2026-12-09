import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type AriResult, ari, ariJson, expectOk } from "./cli";
import { designText, FEATURE_CRITERIA } from "./design";
import type { TestRepo } from "./git-repo";
import { type ContractFields, contractText } from "./tasks";

export type RunTurn = {
  stage: string;
  agent: string;
  model: string | null;
  agentExitCode: number;
  timedOut: boolean;
  startedAt: string;
  durationMs: number;
  ended: "finished" | "timed-out" | "exited";
  settled: boolean;
  outcome: string;
  failing: string[];
};
export type RunSettle = { stage: string; startedAt: string; durationMs: number; outcome: string; failing: string[] };
export type RunReport = {
  task: string;
  agent: string | null;
  outcome: "done" | "blocked" | "waiting" | "unavailable";
  waitsFor: "approval" | "contract" | null;
  reason: string | null;
  settles: RunSettle[];
  turns: RunTurn[];
};
export type RunResult = AriResult & { report: RunReport };
export type ConfigObject = Record<string, unknown> & { agents?: Record<string, unknown> };
export type StandIn = { log: string; prompts: () => string[] };

export const PROMPT_SEPARATOR = "\n=== turn ===\n";
export const FEATURE_TITLE = "Add the thing";
export const FEATURE_CHECK = "ls src/feature.txt";
export const NO_RETRIES = { retries: 0, retryDelaySeconds: 0 };

export function editConfig(repo: TestRepo, change: (config: ConfigObject) => void): void {
  const config = JSON.parse(repo.read(".ari/config.json")) as ConfigObject;
  change(config);
  repo.write(".ari/config.json", `${JSON.stringify(config, null, 2)}\n`);
}

export function standInAgent(
  repo: TestRepo,
  script: string,
  options: { name?: string; extra?: Record<string, unknown>; routeDefault?: boolean } = {},
): StandIn {
  const name = options.name ?? "fake";
  const log = join(repo.parent, `${name}-prompts.log`);
  const command = ["sh", "-c", `printf '%s${PROMPT_SEPARATOR}' "$1" >> '${log}'; ${script}`, "agent", "{prompt}"];
  editConfig(repo, (config) => {
    config.agents = { ...(config.agents ?? {}), [name]: { command, ...options.extra } };
    if (options.routeDefault !== false) config.routing = { default: name };
  });
  return { log, prompts: () => promptsIn(log) };
}

export function standInReviewer(
  repo: TestRepo,
  script: string,
  options: { name?: string; extra?: Record<string, unknown> } = {},
): StandIn {
  const name = options.name ?? "critic";
  const log = join(repo.parent, `${name}-prompts.log`);
  const command = ["sh", "-c", `printf '%s${PROMPT_SEPARATOR}' "$1" >> '${log}'; ${script}`, "agent", "{prompt}"];
  editConfig(repo, (config) => {
    config.agents = { ...(config.agents ?? {}), [name]: { command, roles: ["review"], ...options.extra } };
    config.review = { agent: name, command: null };
  });
  return { log, prompts: () => promptsIn(log) };
}

export function setRun(repo: TestRepo, run: Record<string, number>): void {
  editConfig(repo, (config) => {
    config.run = run;
  });
}

export function promptsIn(log: string): string[] {
  if (!existsSync(log)) return [];
  return readFileSync(log, "utf8").split(PROMPT_SEPARATOR).slice(0, -1);
}

export async function runTask(
  repo: TestRepo,
  args: readonly string[] = [],
  env?: Record<string, string>,
): Promise<RunResult> {
  const result = await ari(repo, ["run", ...args, "--json"], env === undefined ? {} : { env });
  if (result.stdout.length === 0) throw new Error(`ari run printed nothing: ${result.stderr}`);
  return { ...result, report: JSON.parse(result.stdout) as RunReport };
}

export function featureContract(overrides: Partial<ContractFields> = {}): ContractFields {
  return {
    checks: { feature: { run: FEATURE_CHECK } },
    criteria: [
      { checks: ["feature"], id: "AC-1", text: "The feature file exists" },
      { checks: ["feature"], id: "AC-2", text: "The feature file is documented" },
    ],
    pack: "feature",
    scope: ["src/**"],
    title: FEATURE_TITLE,
    ...overrides,
  };
}

export function featureDesign(): string {
  return designText(FEATURE_TITLE, { "Acceptance criteria": FEATURE_CRITERIA });
}

export async function featureTask(
  repo: TestRepo,
  fields: ContractFields = featureContract(),
  options: { start?: boolean } = {},
): Promise<string> {
  const created = await ariJson<{ id: string; contractPath: string }>(repo, [
    "task",
    "--new",
    fields.title,
    "--pack",
    fields.pack ?? "feature",
  ]);
  repo.write(created.contractPath, contractText(fields));
  await repo.commitAll(`contract ${created.id}`);
  await expectOk(repo, ["task", created.id, options.start === true ? "--start" : "--ready"]);
  return created.id;
}

export function record(repo: TestRepo, id: string): Record<string, unknown> & { attempts: number; status: string } {
  return JSON.parse(repo.read(`.ari/tasks/${id}.json`));
}

export function designWriter(id: string): string {
  const text = featureDesign().replaceAll("'", "'\\''");
  return `mkdir -p .ari/designs && printf '%s' '${text}' > .ari/designs/${id}.md`;
}

export function featureWriter(): string {
  return "mkdir -p src && echo done > src/feature.txt";
}

export function stageScript(id: string): string {
  return `case "$1" in *"Current stage: design."*) ${designWriter(id)} ;; *) ${featureWriter()} ;; esac`;
}

export const REVIEWED_PACK = [
  "name: reviewed",
  "description: Implement, then an agent reviews",
  "stages:",
  "  - name: implement",
  "    instruction: Implement and let the reviewer look.",
  "    gates:",
  "      - { kind: checks, select: all, expect: pass }",
  "      - { kind: review }",
  "      - { kind: scope }",
  "",
].join("\n");
export const PASS_VERDICT = '{"verdict":"pass","findings":[]}';
export const REVIEWER_SCRIPT = "reviewer.sh";

export function reviewerBehaviour(repo: TestRepo, script: string): void {
  writeFileSync(join(repo.parent, REVIEWER_SCRIPT), `${script}\n`);
}

export async function reviewedTask(
  repo: TestRepo,
  options: { reviewer?: Record<string, unknown>; attempts?: number; check?: string } = {},
): Promise<{ id: string; reviewer: StandIn }> {
  repo.write(".ari/packs/reviewed.yaml", REVIEWED_PACK);
  const reviewer = standInReviewer(repo, `. '${join(repo.parent, REVIEWER_SCRIPT)}'`, { extra: options.reviewer });
  reviewerBehaviour(repo, `echo '${PASS_VERDICT}'`);
  await repo.commitAll("reviewed pack");
  const id = await featureTask(
    repo,
    featureContract({
      budget: { attempts: options.attempts ?? 3 },
      checks: { feature: { run: options.check ?? FEATURE_CHECK } },
      pack: "reviewed",
    }),
    { start: true },
  );
  return { id, reviewer };
}
