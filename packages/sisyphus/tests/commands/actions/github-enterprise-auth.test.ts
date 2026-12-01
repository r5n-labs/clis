import { afterEach, describe, expect, test } from "bun:test";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createPrFixture, type PrFixture, writeGitHubPrShim } from "../../helpers/pull-request";

const TEMPLATE_ROOT = join(import.meta.dir, "../../../src/commands/actions/templates/github");
const CREATE_STONE_TEMPLATE = join(TEMPLATE_ROOT, "sis-create-stone.yml");
const RELEASE_TEMPLATE = join(TEMPLATE_ROOT, "sis-release.yml");
const CLI_PATH = join(import.meta.dir, "../../../src/cli.ts");
const EXECUTABLE_MODE = 0o755;
const EXPRESSION = /\$\{\{\s*([^}]+?)\s*\}\}/g;
const RUNS_SIS = /(?:^|[\s(])sis\s/m;
const ACTIONS_TOKEN = "synthetic-actions-token";
const SERVER_URL = "https://github.example.com";
const PR_URL = `${SERVER_URL}/current/project/pull/7`;
const ACTIONS_TOKEN_EXPRESSION = "$" + "{{ secrets.GITHUB_TOKEN }}";
const AMBIENT_VARIABLES = [
  "CI_SERVER_HOST",
  "GH_ENTERPRISE_TOKEN",
  "GH_HOST",
  "GH_TOKEN",
  "GITHUB_ACTIONS",
  "GITHUB_ENTERPRISE_TOKEN",
  "GITHUB_OUTPUT",
  "GITHUB_SERVER_URL",
  "GITHUB_TOKEN",
];

type Step = { name?: string; run?: string; env?: Record<string, string> };
type Workflow = { jobs: Record<string, { steps: Step[] }> };

const fixtures: PrFixture[] = [];

afterEach(() => {
  for (const fixture of fixtures.splice(0)) rmSync(fixture.root, { force: true, recursive: true });
});

async function readWorkflow(path: string): Promise<Workflow> {
  return Bun.YAML.parse(await Bun.file(path).text()) as Workflow;
}

function evaluate(values: Record<string, string>, context: Record<string, string>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(values).map(([key, template]) => [
      key,
      template.replace(EXPRESSION, (_, expression: string) => {
        const value = context[expression];
        if (value === undefined) throw new Error(`No value for ${expression} in this event`);
        return value;
      }),
    ]),
  );
}

function writeGhWithHostAuthentication(root: string): void {
  const responder = join(root, "gh-responder");
  writeGitHubPrShim(responder);
  writeFileSync(
    join(root, "bin/gh"),
    `#!/usr/bin/env bun
const args = process.argv.slice(2);
const env = process.env;
const usesGitHubToken = (host) => host === "github.com" || host.endsWith(".ghe.com") || host === "github.localhost";
const tokenFor = (host) => usesGitHubToken(host) ? env.GH_TOKEN || env.GITHUB_TOKEN : env.GH_ENTERPRISE_TOKEN || env.GITHUB_ENTERPRISE_TOKEN;
const option = (name) => { const index = args.indexOf(name); return index >= 0 ? args[index + 1] : undefined; };
const repository = option("--repo")?.split("/");
const host = option("--hostname") ?? (repository?.length === 3 ? repository[0] : env.GH_HOST ?? "github.com");
if (args[0] === "auth") {
  const known = new Set([env.GH_HOST, env.GH_TOKEN || env.GITHUB_TOKEN ? "github.com" : undefined]);
  if (!known.has(host) || !tokenFor(host)) {
    console.error("You are not logged into any accounts on " + host);
    process.exit(1);
  }
}
if (!tokenFor(host)) {
  console.error("gh: no token for " + host);
  process.exit(4);
}
const child = Bun.spawnSync([${JSON.stringify(join(responder, "gh"))}, ...args], { stdio: ["inherit", "inherit", "inherit"] });
process.exit(child.exitCode);
`,
    { mode: EXECUTABLE_MODE },
  );
  writeFileSync(join(root, "bin/sis"), `#!/bin/sh\nexec "${process.execPath}" "${CLI_PATH}" "$@"\n`, {
    mode: EXECUTABLE_MODE,
  });
}

function actionsEnvironment(fixture: PrFixture, step: Step, outputPath: string): Record<string, string> {
  const inherited = Object.fromEntries(
    Object.entries(fixture.env).filter(
      (entry): entry is [string, string] => entry[1] !== undefined && !AMBIENT_VARIABLES.includes(entry[0]),
    ),
  );
  const stepEnv = evaluate(step.env ?? {}, {
    "github.event.pull_request.html_url": PR_URL,
    "secrets.GITHUB_TOKEN": ACTIONS_TOKEN,
  });
  return { ...inherited, ...stepEnv, GITHUB_ACTIONS: "true", GITHUB_OUTPUT: outputPath, GITHUB_SERVER_URL: SERVER_URL };
}

describe("generated GitHub workflows on GitHub Enterprise Server", () => {
  test("the create-stone step authenticates gh for the server it runs on", async () => {
    const fixture = await createPrFixture("github", { remote: `${SERVER_URL}/current/project.git`, url: PR_URL });
    fixtures.push(fixture);
    writeGhWithHostAuthentication(fixture.root);
    writeFileSync(join(fixture.root, "response.json"), JSON.stringify(fixture.response));
    const workflow = await readWorkflow(CREATE_STONE_TEMPLATE);
    const step = workflow.jobs["handle-merge"]?.steps.find((candidate) => candidate.name === "Create stone from PR");
    if (!step?.run) throw new Error("Expected the create-stone step");
    const outputPath = join(fixture.root, "github-output");
    writeFileSync(outputPath, "");

    const result = await Bun.$`bash -e -c ${step.run}`
      .cwd(fixture.root)
      .env(actionsEnvironment(fixture, step, outputPath))
      .nothrow()
      .quiet();

    expect({ exitCode: result.exitCode, stderr: result.stderr.toString() }).toMatchObject({ exitCode: 0 });
    expect(readFileSync(outputPath, "utf8")).toBe("status=created\n");
  });

  test("every step that runs sis hands the Actions token to gh for Enterprise Server hosts", async () => {
    for (const path of [CREATE_STONE_TEMPLATE, RELEASE_TEMPLATE]) {
      const workflow = await readWorkflow(path);
      const steps = Object.values(workflow.jobs)
        .flatMap((job) => job.steps)
        .filter((step) => RUNS_SIS.test(step.run ?? ""));

      expect(steps.length).toBeGreaterThan(0);
      for (const step of steps) {
        expect({ path, step: step.name, token: step.env?.GH_ENTERPRISE_TOKEN }).toEqual({
          path,
          step: step.name,
          token: ACTIONS_TOKEN_EXPRESSION,
        });
      }
    }
  });
});
