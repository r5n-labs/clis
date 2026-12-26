import { generateKeyPairSync } from "node:crypto";
import fs from "node:fs";
import { join } from "node:path";
import { alertQueries } from "./reference-alerts";
import { cliQueries } from "./reference-cli";
import { input, inputs, load, loadSource, type Query, query } from "./reference-kit";
import { runnerQueries } from "./reference-runners";
import { supervisorQueries } from "./reference-supervisor";

const FILE_LOCK_SOURCE = "packages/core/src/util/file-lock.ts";
const LOCK = "x.lock";
const RECORDS_LOCK = "runner-records.lock";
const NOW_MS = 100_000;
const MS_PER_SECOND = 1_000;
const FIXTURE_TOKEN = "fixture-token-value";
const DEFAULT_ROOT = "https://api.github.com";
const NO_ANSWER_LEFT = 599;
const APP_JWT = /^Bearer eyJ[\w-]+\.[\w-]+\.[\w-]+$/;
const PRIVATE_MODE = 0o600;
const DATE_HEADER = /^Date: .*\r\n/m;
const TOKEN_PREFIX = /ghs_/g;
const USER_AGENT = "r5n-hydra";

type Answer = { body: string; headers: Record<string, string>; status: number };
type Scenario = {
  answers: Answer[];
  cached?: boolean;
  key?: string;
  kind: "list" | "request";
  method?: string;
  operation: string;
  path: string;
  shape?: "id" | "nothing";
  times?: number;
};

function failure(error: unknown): string {
  const { exitCode, hint, message } = error as { exitCode?: number; hint?: string; message: string };
  return JSON.stringify([message, hint ?? "", exitCode ?? 1]);
}

function outcome(run: () => unknown): string {
  try {
    return JSON.stringify(run());
  } catch (error) {
    return failure(error);
  }
}

function eachCase<T>(run: (value: T) => unknown): string {
  return input(0)
    .map((value: T) => outcome(() => run(value)))
    .join("\n");
}

function publish(file: string, text: string): void {
  fs.writeFileSync(`${file}.new`, text);
  fs.renameSync(`${file}.new`, file);
}

function serve(answers: readonly Answer[], agent: string = USER_AGENT) {
  const claims: string[] = [];
  const requests: string[] = [];
  const server = Bun.serve({
    async fetch(request) {
      const { origin, pathname, search } = new URL(request.url);
      const etag = request.headers.get("if-none-match");
      const authorization = request.headers.get("authorization") ?? "";
      if (authorization.startsWith("Bearer eyJ")) claims.push(authorization.slice("Bearer ".length));
      const complete =
        (agent === "" || (request.headers.get("user-agent") === agent && authorization.startsWith("Bearer "))) &&
        (authorization.endsWith(` ${FIXTURE_TOKEN}`) || APP_JWT.test(authorization)) &&
        request.headers.get("accept") === "application/vnd.github+json" &&
        request.headers.get("x-github-api-version") === "2022-11-28" &&
        (await request.text()) === "";
      requests.push([request.method, pathname + search, etag ?? "", complete ? "" : "incomplete"].join(" ").trim());
      const answer = answers[requests.length - 1] ?? { body: "", headers: {}, status: NO_ANSWER_LEFT };
      const headers = Object.entries(answer.headers).map(([name, value]) => [name, value.replaceAll("<root>", origin)]);
      return new Response(answer.body === "" ? null : answer.body, { headers, status: answer.status });
    },
    hostname: "127.0.0.1",
    port: 0,
  });
  return { claims, requests, stop: () => server.stop(true), url: `http://127.0.0.1:${server.port}` };
}

async function askWithCurl(url: string): Promise<{ code: number; stderr: string; stdout: string }> {
  const config = `url = "${url}"\nheader = "Authorization: Bearer ${FIXTURE_TOKEN}"\n`;
  const args = ["--disable", "--silent", "--show-error", "--include", "--config", "-"];
  const env = { HOME: process.cwd(), PATH: process.env.PATH ?? "" };
  const child = Bun.spawn(["curl", ...args], { env, stderr: "pipe", stdin: Buffer.from(config), stdout: "pipe" });
  const [stdout, stderr] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text()]);
  return { code: await child.exited, stderr, stdout: stdout.replace(DATE_HEADER, "") };
}

async function askWithGh(url: string): Promise<{ code: number; stderr: string; stdout: string }> {
  const home = process.cwd();
  const env = {
    GH_CONFIG_DIR: home,
    GH_ENTERPRISE_TOKEN: FIXTURE_TOKEN,
    GH_NO_UPDATE_NOTIFIER: "1",
    GH_TELEMETRY: "0",
    GH_TOKEN: FIXTURE_TOKEN,
    HOME: home,
    HTTPS_PROXY: "http://127.0.0.1:1",
    PATH: process.env.PATH ?? "",
  };
  const child = Bun.spawn(["gh", "api", "--include", url], { env, stderr: "pipe", stdin: "ignore", stdout: "pipe" });
  const [stdout, stderr] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text()]);
  return { code: await child.exited, stderr, stdout: stdout.replace(DATE_HEADER, "") };
}

async function runScenario(scenario: Scenario) {
  const { createEtagCache, createGitHubClient } = await loadSource("github/index.ts");
  const { number, object } = await load("packages/hydra/node_modules/banditypes");
  const server = serve(scenario.answers);
  const api = createGitHubClient({ apiUrl: server.url, auth: { token: async () => FIXTURE_TOKEN } });
  const entry = object({ id: number() });
  const cache = scenario.cached ? createEtagCache() : undefined;
  const call = () =>
    scenario.kind === "list"
      ? api.paginate({ cache, item: entry, key: scenario.key, operation: scenario.operation, path: scenario.path })
      : api.request({
          method: scenario.method,
          operation: scenario.operation,
          path: scenario.path,
          schema: scenario.shape === "nothing" ? () => "nothing" : entry,
        });
  waited = 0;
  const results: unknown[] = [];
  for (let time = 0; time < (scenario.times ?? 1); time++) {
    results.push(await call().catch((error: Error) => ({ error: error.message })));
  }
  await server.stop();
  return JSON.stringify({ requests: server.requests, results, waited });
}

type Minting = { answers: Answer[]; seconds: number[] };

let waited = 0;

function stopTheClock(): void {
  Date.now = () => NOW_MS;
  Bun.sleep = async (ms) => {
    waited += Number(ms);
  };
}

async function runMinting({ answers, seconds }: Minting) {
  const { appCredentials } = await loadSource("github/index.ts");
  const key = generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey;
  fs.writeFileSync("app.pem", key.export({ format: "pem", type: "pkcs8" }), { mode: PRIVATE_MODE });
  const settings = { appId: 12, installationId: 34, mode: "app", privateKeyPath: join(process.cwd(), "app.pem") };
  const server = serve(answers);
  const credentials = appCredentials(settings, server.url);
  const results: string[] = [];
  for (const second of seconds) {
    Date.now = () => second * MS_PER_SECOND;
    results.push(await credentials.token().catch(failure));
  }
  await server.stop();
  const claims = server.claims.map((jwt) => jwt.slice(0, jwt.lastIndexOf(".")));
  return JSON.stringify({ claims, requests: server.requests, results });
}

async function printedAnswers(ask: typeof askWithGh): Promise<string> {
  const recorded: unknown[] = [];
  for (const { answers } of input(0) as Scenario[]) {
    const server = serve(answers);
    const said = [];
    for (const _ of answers) said.push(await ask(`${server.url}/`));
    await server.stop();
    recorded.push(JSON.parse(JSON.stringify(said).replaceAll(server.url, DEFAULT_ROOT)));
  }
  return recorded.map((said) => JSON.stringify(said).replace(TOKEN_PREFIX, "<ghs>")).join("\n");
}

const queries: Record<string, Query> = {
  ...cliQueries,
  ...alertQueries,
  ...runnerQueries,
  ...supervisorQueries,
  "config-loads": async () => {
    const { configFailure, loadConfig } = await loadSource("config/load.ts");
    const home = join(process.cwd(), "loads");
    fs.mkdirSync(home);
    return eachCase((text: string) => {
      fs.writeFileSync(join(home, "config.json"), text);
      const failed = configFailure(loadConfig(home));
      if (failed) throw failed;
      return "ok";
    }).replaceAll(home, "<home>");
  },
  "app-tokens": async () => {
    stopTheClock();
    const outcomes: string[] = [];
    for (const minting of input(0)) outcomes.push(await runMinting(minting));
    return outcomes.join("\n");
  },
  "api-roots": async () => {
    const { resolveApiUrl } = await loadSource("github/index.ts");
    return eachCase((value: string) => resolveApiUrl({ HYDRA_GITHUB_API_URL: value }));
  },
  "curl-answers": () => printedAnswers(askWithCurl),
  "gh-answers": () => printedAnswers(askWithGh),
  "github-client": async () => {
    stopTheClock();
    const outcomes: string[] = [];
    for (const scenario of input(0)) outcomes.push(await runScenario(scenario));
    return outcomes.join("\n");
  },
  "github-serve": async () => {
    const [scenario] = input(0) as Scenario[];
    const server = serve(scenario?.answers ?? [], inputs[1]);
    publish("server.url", server.url);
    while (!fs.existsSync("server.stop")) await Bun.sleep(20);
    await server.stop();
    publish("server.requests", server.requests.join("\n"));
    return "";
  },
  "github-targets": async () => {
    const { describeGitHubTarget, parseGitHubUrl } = await loadSource("providers/github-url.ts");
    const { runnersPath } = await loadSource("github/index.ts");
    return eachCase((url: string) => {
      const target = parseGitHubUrl(url);
      return [describeGitHubTarget(target), runnersPath(target)];
    });
  },
  "guard-names": async () => {
    const { acquireLockFile } = await load(FILE_LOCK_SOURCE);
    const statFile = fs.fstatSync;
    return input(0)
      .map(([content, ino, mtimeNs]: [string, string, string]) => {
        const guards: string[] = [];
        fs.writeFileSync(LOCK, content);
        Object.assign(fs, { fstatSync: () => ({ ino: BigInt(ino), mtimeNs: BigInt(mtimeNs) }) });
        const isStale = () => {
          guards.push(...fs.readdirSync(".").filter((name) => name.includes(".break-")));
          return true;
        };
        acquireLockFile(LOCK, { isStale, owner: "me", pollMs: 1, timeoutMs: 0 });
        Object.assign(fs, { fstatSync: statFile });
        fs.rmSync(LOCK);
        return guards.join(" ");
      })
      .join("\n");
  },
  homes: async () => {
    const { resolveHome } = await loadSource("home.ts");
    return eachCase(({ args, home }: { args: string[]; home: string | null }) => {
      const found = resolveHome(args, { HOME: "/home/ada", HYDRA_HOME: home ?? undefined });
      return [found.home, found.source, found.argv];
    });
  },
  "job-hook-settings": async () => {
    const { resolveJobHooks } = await loadSource("providers/job-hooks.ts");
    return eachCase((text: string) => resolveJobHooks(JSON.parse(text)));
  },
  "key-problems": async () => {
    const { appCredentials } = await loadSource("github/index.ts");
    const pem = { format: "pem", type: "pkcs8" } as const;
    const rsa = generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey;
    const ec = generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey;
    const keys: Record<string, () => void> = {
      directory: () => fs.mkdirSync("directory", { mode: 0o700 }),
      "ec.pem": () => fs.writeFileSync("ec.pem", ec.export(pem), { mode: PRIVATE_MODE }),
      "encrypted.pem": () => {
        const encrypted = rsa.export({ ...pem, cipher: "aes-256-cbc", passphrase: "fixture" });
        fs.writeFileSync("encrypted.pem", encrypted, { mode: PRIVATE_MODE });
      },
      "missing.pem": () => {},
      "open.pem": () => fs.writeFileSync("open.pem", rsa.export(pem), { mode: 0o640 }),
      "text.pem": () => fs.writeFileSync("text.pem", "not a key", { mode: PRIVATE_MODE }),
    };
    const problems: string[] = [];
    for (const name of input(0)) {
      keys[name]?.();
      const settings = { appId: 12, installationId: 34, mode: "app", privateKeyPath: join(process.cwd(), name) };
      const problem = await appCredentials(settings, "http://127.0.0.1:1").token().catch(failure);
      problems.push(problem.replaceAll(process.cwd(), "<dir>"));
    }
    return problems.join("\n");
  },
  "record-many": async () => {
    const { loadConfig } = await loadSource("config/load.ts");
    const { recordRunner } = await loadSource("runner-records.ts");
    const record = { directory: "/srv/runners/x", profile: "typescript" };
    fs.writeFileSync("typescript.ready", "");
    for (let id = 0; id < Number(inputs[0]); id++) {
      await recordRunner(loadConfig(process.cwd()), { ...record, id: String(id) });
    }
    fs.writeFileSync("typescript.done", "");
    return "";
  },
  "record-runners": async () => {
    const { loadConfig } = await loadSource("config/load.ts");
    const records = await loadSource("runner-records.ts");
    const [config, first, second] = [loadConfig(process.cwd()), input(0), input(1)];
    await records.recordRunner(config, first);
    await records.recordRunner(config, second);
    await records.setDesiredState(config, first.profile, [first.id], "stopped");
    await records.recordRunner(config, { ...second, agentId: 77 });
    await records.dropRunnerRecords(config, "ci", ["gone"]);
    return fs.readFileSync("config.json", "utf8");
  },
  "runner-counts": async () => {
    const { parseRunnerCount } = await loadSource("utils.ts");
    return eachCase((text: string) => parseRunnerCount(text));
  },
  "runner-prefixes": async () => {
    const { parseRunnerNamePrefix } = await loadSource("utils.ts");
    return eachCase((text: string) => parseRunnerNamePrefix(text));
  },
  "try-records-lock": async () => {
    const { acquireLockFile, releaseLockFile } = await load(FILE_LOCK_SOURCE);
    const staleMs = Number(inputs[0]);
    const isStale = ({ modifiedMs }: { modifiedMs: number }) => Date.now() - modifiedMs > staleMs;
    const taken = acquireLockFile(RECORDS_LOCK, { isStale, owner: "me", pollMs: 1, timeoutMs: 0 });
    releaseLockFile(RECORDS_LOCK, "me");
    return taken ? "taken" : "held";
  },
};

const answer = queries[query];
if (!answer) throw new Error(`Unknown query ${query}, expected one of ${Object.keys(queries).join(", ")}`);
process.stdout.write(await answer(), () => process.exit(0));
