import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { ari, expectOk, startedTask } from "../helpers/cli";
import { createRepo, type TestRepo } from "../helpers/git-repo";

type Payload = { state: { path: string }; questions: Record<string, { criteria: Record<string, string> }> };
type Review = { ok: boolean; argus?: { candidates: number; included: number; pending: number; used: boolean } };

const ARGUS_CLI = join(import.meta.dir, "..", "..", "..", "argus", "src", "cli.ts");
const KEY = "fixture-key";
const FLAGGED = "misleading";
const CONFIDENCE = 0.9;
const PASS = '{"verdict":"pass","findings":[]}';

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
      return Response.json({ answers, model: "jev-1.13.0", usage: { input_tokens: 1, output_tokens: 1 } });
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
  await expectOk(repo, ["init"]);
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

function configure(mode: "cached" | "run"): void {
  const config = JSON.parse(repo.read(".ari/config.json"));
  const judge = {
    command: ["sh", "-c", `printf '%s' "$1" > '${seen}'; echo '${PASS}'`, "judge", "{prompt}"],
    roles: ["review"],
  };
  const review = { agent: "judge", argus: { command: [process.execPath, ARGUS_CLI], config: argusConfig, mode } };
  repo.write(".ari/config.json", JSON.stringify({ ...config, agents: { judge }, review }, null, 2));
}

async function review(env: Record<string, string>): Promise<Review> {
  const result = await ari(repo, ["review", "--json"], { env });
  expect(result.exitCode).toBe(0);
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
