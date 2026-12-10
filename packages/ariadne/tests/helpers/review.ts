import { expect } from "bun:test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { type FakeArgus, fakeArgus } from "./argus";
import { type AriResult, ari, cliEnv, expectOk, startedTask } from "./cli";
import { createRepo, type TestRepo } from "./git-repo";

export type ArgusRepo = { argusConfig: string; fake: FakeArgus; repo: TestRepo; seen: string };
export type ArgusReview<Report> = {
  changedTask: (pack?: string) => Promise<string>;
  environment: (extra?: Record<string, string>) => Record<string, string>;
  prompt: () => string;
  review: (flags?: string[], env?: Record<string, string>) => Promise<AriResult & { report: Report }>;
  section: () => string;
  trust: () => Promise<void>;
};

export const ARGUS_HEADING = "## Candidates from a decision model (not verified defects)";
export const UNTRUSTED = { ARI_TRUST_CONFIG: "0" };
export const ARGUS_CREDENTIALS = {
  CLOUDFLARE_ACCOUNT_ID: "account-marker",
  CLOUDFLARE_API_TOKEN: "cloudflare-marker",
  CLOUDFLARE_AUTH_TOKEN: "auth-marker",
  TYPESAFE_API_KEY: "typesafe-marker",
  TYPESAFE_API_URL: "http://127.0.0.1:9/v1/systemone",
  CLEF_API_KEY: "clef-marker",
  CLEF_API_URL: "http://127.0.0.1:9/v1/clef",
  CLEF_FLASH_API_KEY: "flash-marker",
  CLEF_FLASH_API_URL: "http://127.0.0.1:9/v1/clef-flash",
};

const REVIEW_PACK = [
  "name: reviewed",
  "description: Implement, then an agent reviews",
  "stages:",
  "  - name: implement",
  "    instruction: Implement and let the reviewer look.",
  "    gates:",
  "      - { kind: review }",
  "      - { kind: scope }",
  "",
].join("\n");

export async function createArgusRepo(): Promise<ArgusRepo> {
  const repo = await createRepo({ initialise: false });
  const argusConfig = join(repo.parent, "argus-state", "config.json");
  mkdirSync(dirname(argusConfig), { recursive: true });
  writeFileSync(argusConfig, "{}\n");
  const fake = fakeArgus(repo.parent);
  repo.write("README.md", "# fixture\n");
  repo.write(".ari/packs/reviewed.yaml", REVIEW_PACK);
  await repo.commitAll("base");
  await expectOk(repo, ["install"]);
  await repo.commitAll("init");
  return { argusConfig, fake, repo, seen: join(repo.parent, "prompt.txt") };
}

export function answer(text: string): string {
  return `cat <<'ARI_EOF'\n${text}\nARI_EOF`;
}

export async function changedTask(repo: TestRepo, pack = "basic"): Promise<string> {
  const id = await startedTask(repo, {
    checks: { feature: { run: "test -f src/feature.txt" } },
    criteria: [{ checks: ["feature"], id: "AC-1", text: "The feature file exists" }],
    pack,
    scope: ["src/**"],
    title: "Add the feature",
  });
  repo.write("src/feature.txt", "done\n");
  return id;
}

export function argusReview<Report>(current: () => ArgusRepo): ArgusReview<Report> {
  const environment = (extra: Record<string, string> = {}): Record<string, string> => {
    const { fake, repo } = current();
    return { PATH: `${fake.directory}:${cliEnv(repo).PATH}`, ...extra };
  };
  const prompt = (): string => readFileSync(current().seen, "utf8");
  return {
    changedTask: (pack) => changedTask(current().repo, pack),
    environment,
    prompt,
    review: async (flags = [], env = {}) => {
      const result = await ari(current().repo, ["review", ...flags, "--json"], { env: environment(env) });
      return { ...result, report: JSON.parse(result.stdout) as Report };
    },
    section: () => {
      const text = prompt();
      const start = text.indexOf(ARGUS_HEADING);
      if (start === -1) return "";
      const end = text.indexOf("\n\n## ", start);
      return text.slice(start, end === -1 ? undefined : end);
    },
    trust: async () => {
      const result = await ari(current().repo, ["approve", "--config", "--yes", "--json"], {
        env: environment(UNTRUSTED),
      });
      expect(result.exitCode).toBe(0);
    },
  };
}
