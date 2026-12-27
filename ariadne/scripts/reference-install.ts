import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { requireInside, requireOwnHome } from "./own-home";
import { inputFile, loadSource, plain, type Query } from "./reference-kit";
import { managedActs } from "./reference-managed";
import { answered, filesUnder, TEMPORARY_NAME, withoutReasons } from "./reference-store";

type Step = [name: string, ...args: never[]];
type Act = (...args: never[]) => unknown;
type Answers = { agents: string[]; init: boolean; targets: string[] };
type Asked = [state: { targets: { agent: string | null }[] }, answers: Answers];

const FILES = "files";
const HOME = `${FILES}/home`;
const PROJECT = `${FILES}/project`;
const PROGRAMS = `${FILES}/bin`;
const GIT_PROGRAM = "bin";
const TARGET_KINDS = ["hooks", "config", "git", "routing", "memory", "signing"];
const WHOLE_PATH = "WHOLE_PATH";
const DOCTOR_RUNNING = "0.9.1";
const GIT_DIRECTORY = `${PROJECT}/.git/`;
const GIT_WORDS = / with exit code \d+: [^"]*"/g;
const OWN_GIT_FILES = /^files\/project\/\.git\/(hooks\/pre-(commit|push) |ari[ /])/;

function atHome(root: string): string | null {
  const home = join(root, HOME);
  requireInside(root, home);
  if (process.env[WHOLE_PATH] !== undefined) return null;
  const { exitCode, stdout } = Bun.spawnSync([process.execPath, ...process.execArgv, ...process.argv.slice(1)], {
    env: {
      BUN_RUNTIME_TRANSPILER_CACHE_PATH: "0",
      GIT_CEILING_DIRECTORIES: root,
      GIT_CONFIG_NOSYSTEM: "1",
      HOME: home,
      PATH: `${join(root, PROGRAMS)}:${join(root, GIT_PROGRAM)}`,
      TMPDIR: root,
      [WHOLE_PATH]: process.env.PATH ?? "",
    },
    stderr: "inherit",
  });
  if (exitCode !== 0) throw new Error("The query failed at the home of the story");
  return stdout.toString();
}

const shell = (root: string, script: string): void => {
  mkdirSync(join(root, PROJECT), { recursive: true });
  const env = { ...process.env, PATH: `${join(root, GIT_PROGRAM)}:${process.env[WHOLE_PATH]}` };
  execFileSync("/bin/sh", ["-euc", script], { cwd: join(root, PROJECT), env, stdio: ["ignore", "ignore", "inherit"] });
};

async function installActs(root: string): Promise<Record<string, Act>> {
  const project = join(root, PROJECT);
  const state = await loadSource("services/install/state.ts");
  const { installCommand, undoCommand } = await loadSource("services/install/commands.ts");
  const { selfCheck } = await loadSource("services/install/self-check.ts");
  const { readConfig } = await loadSource("services/store.ts");
  const { runDoctor } = await loadSource("services/doctor/run.ts");
  const { renderDoctor } = await loadSource("commands/doctor-render.ts");
  return {
    ...(await managedActs(root)),
    commands: () =>
      TARGET_KINDS.flatMap((kind) =>
        [null, "codex"].map((agent) => [installCommand({ agent, kind }), undoCommand({ agent, kind })]),
      ),
    doctor: async (cwd = PROJECT) => {
      const report = await runDoctor({ cwd: join(root, cwd), version: DOCTOR_RUNNING });
      return { report, text: renderDoctor(report) };
    },
    known: (given: boolean) => state.detectInstallState(project, given ? readConfig(project) : null),
    legacyState: (inProject: boolean) => state.detectLegacyState(inProject ? project : null),
    selfCheck: (rows) => selfCheck(project, rows),
    shell: (script) => shell(root, script),
    state: () => state.detectInstallState(project),
  };
}

const installedFiles = (root: string): string[] =>
  filesUnder(root, FILES).filter((line) => !line.startsWith(GIT_DIRECTORY) || OWN_GIT_FILES.test(line));

async function told(run: () => unknown): Promise<string> {
  let tag = "";
  const line = await answered(async () => {
    try {
      return await run();
    } catch (error) {
      if (error instanceof Error && "_tag" in error) tag = ` ${error._tag}`;
      throw error;
    }
  });
  return `${line}${tag}`;
}

export const installQueries: Record<string, Query> = {
  "installation-plans": async () => {
    const planner = await loadSource("services/install/planner.ts");
    const lines: string[] = [];
    for (const [state, answers] of JSON.parse(inputFile(0)) as Asked[]) {
      const { agents, init, targets } = answers;
      lines.push(
        await told(() => ({
          candidates: planner.candidateTargets(state, agents, init),
          drops: planner.duplicateDrops(state, targets),
          options: planner.targetOptions(state, agents, init),
          preselected: planner.preselectedTargets(state, agents, init),
          relevant: planner.relevantAgents(state),
          routing: planner.routingCandidates(state, agents),
          warnings: planner.installWarnings(state, answers),
        })),
        await told(() => planner.planInstall(state, answers)),
      );
    }
    return lines.join("\n");
  },
  "installation-steps": async () => {
    const root = process.cwd();
    const answer = atHome(root);
    if (answer !== null) return answer;
    requireOwnHome(root);
    const known = await installActs(root);
    const lines: string[] = [];
    for (const [name, ...args] of JSON.parse(inputFile(0)) as Step[]) {
      const act = known[name];
      if (!act) throw new Error(`No step ${name}`);
      lines.push(`${name} ${JSON.stringify(args)}`, withoutReasons(await told(() => act(...args))));
    }
    return plain([...lines, ...installedFiles(root)].join("\n"))
      .replaceAll(TEMPORARY_NAME, "/<temporary>")
      .replaceAll(GIT_WORDS, ' with exit code <words>"');
  },
};
