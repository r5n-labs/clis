import { lstatSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { hostname } from "node:os";
import { dirname, join } from "node:path";
import { shown, variables } from "./reference-cli";
import { checkout, input, inputFile, plain, type Query } from "./reference-kit";
import { response } from "./reference-planner";

type Rule = {
  has: string;
  choice: string;
  status: number;
  headers: Record<string, string>;
  signal: string;
  times: number;
};
type Step = { action: string; subject: string; text: string; words: string[]; vars: [string, string][]; rules: Rule[] };

const CLI_ENTRY = join(checkout, "packages/argus/src/cli.ts");
const MODEL_URL = "http://127.0.0.1:4010/v1/review";
const SUCCESS = 200;
const BUN_CACHES = [":(exclude)Library", ":(exclude).bun", ":(exclude).cache"];
const PERMISSION_BITS = 0o777;
const OCTAL_RADIX = 8;
const COMMIT_TIME = "2026-01-01T00:00:00Z";
const AUTHOR = {
  GIT_AUTHOR_DATE: COMMIT_TIME,
  GIT_AUTHOR_EMAIL: "tester@example.invalid",
  GIT_AUTHOR_NAME: "Tester",
  GIT_COMMITTER_DATE: COMMIT_TIME,
  GIT_COMMITTER_EMAIL: "tester@example.invalid",
  GIT_COMMITTER_NAME: "Tester",
  GIT_CONFIG_GLOBAL: "/dev/null",
};

const command = (words: string[]) => ["bun", "--no-env-file", "--config=/dev/null", CLI_ENTRY, ...words];
const checksum = (text: string) => new Bun.CryptoHasher("sha256").update(text).digest("hex").slice(0, 16);

function state(directory: string): string[] {
  return readdirSync(directory)
    .sort()
    .flatMap((name) => {
      const path = join(directory, name);
      const stat = lstatSync(path);
      const mode = (stat.mode & PERMISSION_BITS).toString(OCTAL_RADIX);
      if (stat.isDirectory()) return [`- ${path}/ ${mode}`, ...state(path)];
      return [`- ${path} ${mode} ${plain(JSON.stringify(readFileSync(path, "utf8")))}`];
    });
}

async function ask({ words, vars, rules }: Step): Promise<string[]> {
  const asked: string[] = [];
  const used = new Map<Rule, number>();
  let interrupt = (_signal: string) => {};
  const server = createServer(async (request, reply) => {
    const parts: Buffer[] = [];
    for await (const part of request) parts.push(part);
    const body = Buffer.concat(parts).toString("utf8");
    const rule = rules.find((each) => body.includes(each.has) && (!each.times || (used.get(each) ?? 0) < each.times));
    if (rule) used.set(rule, (used.get(rule) ?? 0) + 1);
    const { authorization, "content-type": type } = request.headers;
    asked.push(`asked ${request.method} ${request.url} ${authorization} ${type} ${checksum(body)}`);
    if (rule?.signal) return interrupt(rule.signal);
    const status = rule?.status ?? SUCCESS;
    const answer = status === SUCCESS ? JSON.stringify(response(JSON.parse(body), rule?.choice ?? "")) : "";
    reply.writeHead(status, { ...rule?.headers, Connection: "close" }).end(answer);
  });
  await new Promise<void>((listening) => server.listen(0, "127.0.0.1", listening));
  const proxy = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const env = {
    ...variables(),
    ALL_PROXY: proxy,
    HTTPS_PROXY: proxy,
    HTTP_PROXY: proxy,
    TYPESAFE_API_KEY: "fixture-key",
    TYPESAFE_API_URL: MODEL_URL,
    ...Object.fromEntries(vars),
  };
  const child = Bun.spawn(command(words), { env, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  interrupt = (signal) => child.kill(signal as NodeJS.Signals);
  const [stdout, stderr] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text()]);
  const code = await child.exited;
  server.closeAllConnections();
  server.close();
  const streams = [
    ["out:", shown(stdout, false, true)],
    ["err:", shown(stderr, false)],
  ];
  return [
    child.signalCode ? `signal ${child.signalCode}` : `exit ${code}`,
    ...streams.filter(([, said]) => said !== "").flat(),
    ...asked.sort(),
  ] as string[];
}

function git(...words: string[]): void {
  const ran = Bun.spawnSync(["git", ...words], { env: { ...variables(), ...AUTHOR } });
  if (ran.exitCode !== 0) throw new Error(`git ${words.join(" ")} failed: ${ran.stderr}`);
}

const preparations: Record<string, (step: Step) => void> = {
  put: ({ subject, text }) => {
    mkdirSync(dirname(subject), { recursive: true });
    writeFileSync(subject, variablesIn(text));
  },
  remove: ({ subject }) => rmSync(subject, { force: true, recursive: true }),
  commit: () => {
    git("init", "--quiet");
    git("add", "--force", ".", ...BUN_CACHES);
    git("commit", "--quiet", "-m", "fixture");
  },
};

const variablesIn = (text: string) =>
  text.replaceAll("<dir>", process.cwd()).replaceAll("<host>", hostname()).replaceAll("<pid>", String(process.pid));

export const runQueries: Record<string, Query> = {
  "run-cli": async () => {
    const child = Bun.spawn(command(input(0)), { stdin: "ignore", stdout: "inherit", stderr: "inherit" });
    return process.exit(await child.exited);
  },
  "run-course": async () => {
    const lines: string[] = [];
    for (const step of inputFile(0) as Step[]) {
      const prepare = preparations[step.action];
      if (prepare) prepare(step);
      else if (step.action === "state") lines.push(`# ${step.subject}`, ...state(step.subject));
      else lines.push(`$ argus ${JSON.stringify(step.words)}`, ...(await ask(step)));
    }
    return lines.join("\n");
  },
};
