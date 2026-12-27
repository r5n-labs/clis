import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { ari, expectOk, startedTask } from "../helpers/cli";
import { createRepo, type TestRepo } from "../helpers/git-repo";

type Payload = {
  model: string;
  state: { path: string };
  questions: Record<string, { criteria: Record<string, string> }>;
};
type Review = {
  ok: boolean;
  argus?: {
    candidates: number;
    included: number;
    pending: number;
    used: boolean;
    warnings: string[];
    verdicts?: { offered: number; answered: number; sent: number; saved: number };
  };
};

const REPOSITORY = join(import.meta.dir, "..", "..", "..", "..");
const ARGUS_SOURCE = join(REPOSITORY, "packages", "argus", "src", "cli.ts");
const ARGUS_CLI = existsSync(ARGUS_SOURCE) ? ARGUS_SOURCE : join(REPOSITORY, "node_modules", ".bin", "argus");
const KEY = "fixture-key";
const CLEF_KEY = "clef-fixture-key";
const UNSET_ENDPOINTS = {
  CLEF_API_KEY: "",
  CLEF_API_URL: "",
  CLEF_FLASH_API_KEY: "",
  CLEF_FLASH_API_URL: "",
  TYPESAFE_API_KEY: "",
  TYPESAFE_API_URL: "",
};
const FLAGGED = "misleading";
const CONFIDENCE = 0.9;
const PASS = '{"verdict":"pass","findings":[]}';
const MODEL = "judge-model";
const RATIONALE = "The name says one thing and the code does another.";
const ANSWERING_JUDGE = [
  `id=$(printf '%s' "$1" | sed -n 's/^- \\[\\([0-9a-f]*\\)\\] .*/\\1/p' | head -1)`,
  `printf '{"verdict":"pass","findings":[],"candidates":[{"id":"%s","verdict":"confirmed","rationale":"${RATIONALE}"}]}' "$id"`,
].join("; ");

let repo: TestRepo;
let argusConfig: string;
let seen: string;
let server: ReturnType<typeof Bun.serve>;
let asked: { path: string; authorization: string | null }[];

beforeEach(async () => {
  asked = [];
  server = Bun.serve({
    fetch: async (request) => {
      const payload = (await request.json()) as Payload;
      asked.push({ authorization: request.headers.get("authorization"), path: payload.state.path });
      const answers = Object.fromEntries(
        Object.entries(payload.questions).map(([key, question]) => {
          const choices = Object.keys(question.criteria);
          const share = (1 - CONFIDENCE) / (choices.length - 1);
          const probabilities = Object.fromEntries(choices.map((c) => [c, c === FLAGGED ? CONFIDENCE : share]));
          return [key, { choice: FLAGGED, confidence: CONFIDENCE, probabilities, type: "choice" }];
        }),
      );
      return Response.json({ answers, model: payload.model, usage: { input_tokens: 1, output_tokens: 1 } });
    },
    hostname: "127.0.0.1",
    port: 0,
  });
  repo = await createRepo({ initialise: false });
  seen = join(repo.parent, "prompt.txt");
  argusConfig = join(repo.parent, "argus-state", "config.json");
  mkdirSync(dirname(argusConfig), { recursive: true });
  repo.write("README.md", "# fixture\n");
  repo.write("src/unrelated.ts", "export function unrelated(): number {\n  return 1;\n}\n");
  await repo.commitAll("base");
  await expectOk(repo, ["install"]);
  await repo.commitAll("init");
});

afterEach(async () => {
  await server.stop(true);
  repo.dispose();
});

function endpoint(): string {
  return `http://127.0.0.1:${server.port}/v1/systemone`;
}

async function argus(args: string[], env: Record<string, string> = {}): Promise<{ code: number; stdout: string }> {
  const child = Bun.spawn([process.execPath, ARGUS_CLI, ...args], {
    cwd: repo.root,
    env: { HOME: join(repo.parent, "home"), PATH: process.env.PATH ?? "", ...env },
    stderr: "ignore",
    stdout: "pipe",
  });
  const [stdout, code] = await Promise.all([new Response(child.stdout).text(), child.exited]);
  return { code, stdout };
}

function configure(mode: "cached" | "run", verdicts = false, answering = verdicts): void {
  const config = JSON.parse(repo.read(".ari/config.json"));
  const answer = answering ? ANSWERING_JUDGE : `echo '${PASS}'`;
  const judge = {
    command: ["sh", "-c", `printf '%s' "$1" > '${seen}'; ${answer}`, "judge", "{prompt}"],
    ...(verdicts ? { model: MODEL, modelFlag: "--model" } : {}),
    roles: ["review"],
  };
  const argus = {
    command: [process.execPath, ARGUS_CLI],
    config: argusConfig,
    mode,
    ...(verdicts ? { verdicts } : {}),
  };
  repo.write(
    ".ari/config.json",
    JSON.stringify({ ...config, agents: { judge }, review: { agent: "judge", argus } }, null, 2),
  );
}

async function review(env: Record<string, string>): Promise<Review> {
  const result = await ari(repo, ["review", "--json"], { env: { ...UNSET_ENDPOINTS, ...env } });
  if (result.exitCode !== 0) throw new Error(`ari review exited ${result.exitCode}: ${result.stdout}${result.stderr}`);
  return JSON.parse(result.stdout) as Review;
}

test("reads what the real argus prints: cached answers, the endpoint identity, and a run that is limited to the change", async () => {
  expect((await argus(["init", "--root", repo.root, "--config", argusConfig, "--json"])).code).toBe(0);
  configure("cached");
  await startedTask(repo, {
    checks: { feature: { run: "test -f src/feature.ts" } },
    criteria: [{ checks: ["feature"], id: "AC-1", text: "The feature exists" }],
    scope: ["src/**"],
    title: "Add the feature",
  });
  repo.write("src/feature.ts", "export function readFlag(): number {\n  return 1;\n}\n");
  const credentials = { TYPESAFE_API_KEY: KEY, TYPESAFE_API_URL: endpoint() };
  const primed = await argus(
    ["run", "--config", argusConfig, "--only", "src/feature.ts", "--retries", "0", "--json"],
    credentials,
  );
  expect(primed.code).toBe(0);
  expect(asked.map((request) => request.path)).toEqual(["src/feature.ts"]);

  const unaware = await review({});
  expect(unaware.argus).toMatchObject({ candidates: 0, pending: 1, used: true });

  const cached = await review({ TYPESAFE_API_URL: endpoint() });
  expect(cached.argus).toMatchObject({ candidates: 1, included: 1, pending: 0, used: true });
  expect(readFileSync(seen, "utf8")).toContain(
    `src/feature.ts:1 feature.ts.readFlag: question "naming-accuracy", answer "${FLAGGED}", confidence ${CONFIDENCE.toFixed(2)}`,
  );
  expect(asked).toHaveLength(1);

  repo.write("src/fresh.ts", "export function freshFlag(): number {\n  return 2;\n}\n");
  configure("run");
  const ran = await review(credentials);
  expect(ran.argus).toMatchObject({ candidates: 2, used: true });
  expect(asked.map((request) => request.path)).toEqual(["src/feature.ts", "src/fresh.ts"]);
  expect(asked[1]?.authorization).toBe(`Bearer ${KEY}`);
  expect(readFileSync(seen, "utf8")).toContain("src/fresh.ts:1 fresh.ts.freshFlag");
});

test("reads the answers of a self-hosted Clef endpoint only while CLEF_API_URL names it", async () => {
  expect((await argus(["init", "--root", repo.root, "--config", argusConfig, "--json"])).code).toBe(0);
  expect((await argus(["config", "set", "model", "clef", "--config", argusConfig])).code).toBe(0);
  configure("cached");
  await startedTask(repo, {
    checks: { feature: { run: "test -f src/feature.ts" } },
    criteria: [{ checks: ["feature"], id: "AC-1", text: "The feature exists" }],
    scope: ["src/**"],
    title: "Add the feature",
  });
  repo.write("src/feature.ts", "export function readFlag(): number {\n  return 1;\n}\n");
  const credentials = { CLEF_API_KEY: CLEF_KEY, CLEF_API_URL: endpoint() };
  const primed = await argus(
    ["run", "--config", argusConfig, "--only", "src/feature.ts", "--retries", "0", "--json"],
    credentials,
  );
  expect(primed.code).toBe(0);
  expect(asked).toEqual([{ authorization: `Bearer ${CLEF_KEY}`, path: "src/feature.ts" }]);

  const cached = await review({ CLEF_API_URL: endpoint() });
  expect(cached.argus).toMatchObject({ candidates: 1, included: 1, pending: 0, used: true });

  const unset = await review({});
  expect(unset.argus).toMatchObject({ candidates: 0, pending: 1, used: true });
  expect(asked).toHaveLength(1);

  repo.write("src/fresh.ts", "export function freshFlag(): number {\n  return 2;\n}\n");
  configure("run");
  const ran = await review(credentials);
  expect(ran.argus).toMatchObject({ candidates: 2, used: true });
  expect(asked.map((request) => request.path)).toEqual(["src/feature.ts", "src/fresh.ts"]);
  expect(asked[1]?.authorization).toBe(`Bearer ${CLEF_KEY}`);
});

test("sends an explicit answer through the real argus: snapshot, template, import, and the verdict is stored", async () => {
  expect((await argus(["init", "--root", repo.root, "--config", argusConfig, "--json"])).code).toBe(0);
  configure("cached", true);
  await startedTask(repo, {
    checks: { feature: { run: "test -f src/feature.ts" } },
    criteria: [{ checks: ["feature"], id: "AC-1", text: "The feature exists" }],
    scope: ["src/**"],
    title: "Add the feature",
  });
  repo.write("src/feature.ts", "export function readFlag(): number {\n  return 1;\n}\n");
  const primed = await argus(["run", "--config", argusConfig, "--only", "src/feature.ts", "--retries", "0", "--json"], {
    TYPESAFE_API_KEY: KEY,
    TYPESAFE_API_URL: endpoint(),
  });
  expect(primed.code).toBe(0);
  expect(asked).toHaveLength(1);

  const reviewed = await review({ TYPESAFE_API_URL: endpoint() });

  expect(reviewed.argus).toMatchObject({ candidates: 1, included: 1, used: true, warnings: [] });
  expect(reviewed.argus?.verdicts).toMatchObject({ answered: 1, offered: 1, saved: 1, sent: 1 });
  expect(readFileSync(seen, "utf8")).toMatch(/^- \[[0-9a-f]{8}\] src\/feature\.ts:1 feature\.ts\.readFlag: /m);
  expect(asked).toHaveLength(1);
  const stored = readdirSync(join(dirname(argusConfig), "verifications"));
  expect(stored).toHaveLength(1);
  const verification = JSON.parse(readFileSync(join(dirname(argusConfig), "verifications", stored[0] ?? ""), "utf8"));
  expect(verification.review.reviewer.model).toBe(MODEL);
  expect(verification.review.verdicts).toEqual([
    { evidence: [], rationale: RATIONALE, reviewId: stored[0]?.replace(".json", ""), verdict: "confirmed" },
  ]);

  const created = await argus(["report", "create", "--config", argusConfig, "--only", "src/feature.ts", "--json"], {
    TYPESAFE_API_URL: endpoint(),
  });
  const results = JSON.parse(created.stdout).results as { verification: { verdict: string } | null }[];
  expect(results.map((result) => result.verification?.verdict)).toEqual(["confirmed"]);

  configure("cached", true, false);
  const again = await review({ TYPESAFE_API_URL: endpoint() });
  expect(again.argus).toMatchObject({ candidates: 0, included: 0 });
  expect(again.argus?.verdicts).toMatchObject({ answered: 0, offered: 0, saved: 0, sent: 0 });
  expect(readdirSync(join(dirname(argusConfig), "verifications"))).toEqual(stored);
});
