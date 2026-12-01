import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const EXECUTABLE_MODE = 0o755;
const CORE_PATH = resolve(import.meta.dir, "../../../core/index.ts");
const PROVIDERS_PATH = resolve(import.meta.dir, "../../src/providers/index.ts");

export type ShimRule = { contains: string[]; stdout?: string; stderr?: string; exitCode?: number };

export type CommandShim = {
  bin: string;
  calls: () => string[][];
  env: NodeJS.ProcessEnv;
  rules: (r: ShimRule[]) => void;
};

export function createCommandShim(root: string, names: readonly string[]): CommandShim {
  const bin = join(root, "bin");
  const callsPath = join(root, "shim-calls");
  const rulesPath = join(root, "shim-rules.json");
  mkdirSync(bin, { recursive: true });
  writeFileSync(callsPath, "");
  writeFileSync(rulesPath, "[]");

  for (const name of names) {
    writeFileSync(
      join(bin, name),
      `#!/usr/bin/env bun
import { appendFileSync, readFileSync } from "node:fs";
const args = process.argv.slice(2);
appendFileSync(${JSON.stringify(callsPath)}, JSON.stringify([${JSON.stringify(name)}, ...args]) + "\\n");
const rules = JSON.parse(readFileSync(${JSON.stringify(rulesPath)}, "utf8"));
const rule = rules.find((candidate) => candidate.contains.every((part) => [${JSON.stringify(name)}, ...args].includes(part)));
if (rule?.stdout) process.stdout.write(rule.stdout);
if (rule?.stderr) process.stderr.write(rule.stderr);
process.exit(rule?.exitCode ?? 0);
`,
      { mode: EXECUTABLE_MODE },
    );
  }

  return {
    bin,
    calls: () =>
      readFileSync(callsPath, "utf8")
        .split("\n")
        .filter(Boolean)
        .map((line) => JSON.parse(line) as string[]),
    env: { ...process.env, PATH: `${bin}:${process.env.PATH}` },
    rules: (rules) => writeFileSync(rulesPath, JSON.stringify(rules)),
  };
}

export type ProviderRun = { exitCode: number; stdout: string; stderr: string; result?: unknown; error?: ErrorShape };

type ErrorShape = { message: string; hint?: string; tag?: string };

export async function runProviderCall(
  cwd: string,
  env: NodeJS.ProcessEnv,
  provider: "github" | "gitlab",
  call: string,
  remote: { host?: string; apiUrl?: string } = {},
): Promise<ProviderRun> {
  const source = `
import { Exit } from ${JSON.stringify(CORE_PATH)};
import { GitHubProvider, GitLabProvider } from ${JSON.stringify(PROVIDERS_PATH)};
const info = { owner: "current", provider: ${JSON.stringify(provider)}, repo: "project", ...${JSON.stringify(remote)} };
const provider = ${provider === "github" ? "new GitHubProvider(info)" : "new GitLabProvider(info)"};
try {
  const result = await (async () => { ${call} })();
  console.log("RESULT " + JSON.stringify({ result: result ?? null }));
} catch (error) {
  console.log("RESULT " + JSON.stringify({ error: { message: error.message, hint: error instanceof Exit ? error.hint : undefined, tag: error._tag } }));
}
`;
  const child = Bun.spawn([process.execPath, "--eval", source], {
    cwd,
    env,
    stderr: "pipe",
    stdin: "ignore",
    stdout: "pipe",
  });
  const [exitCode, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  const line = stdout.split("\n").find((candidate) => candidate.startsWith("RESULT "));
  const parsed = line ? (JSON.parse(line.slice("RESULT ".length)) as { result?: unknown; error?: ErrorShape }) : {};
  return { exitCode, stderr, stdout, ...parsed };
}
