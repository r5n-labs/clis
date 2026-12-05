import { afterEach, beforeEach } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { runProcess } from "@r5n/cli-core/testing";
import { CONFIG_PATH, defaultConfigText } from "../../src/services/store";

export type TestRepo = {
  parent: string;
  root: string;
  env: Record<string, string>;
  git: (...args: string[]) => Promise<string>;
  gitIn: (cwd: string, ...args: string[]) => Promise<string>;
  write: (path: string, text: string) => void;
  read: (path: string) => string;
  commitAll: (message: string) => Promise<string>;
  dispose: () => void;
};

const ISOLATED_KEYS = ["GIT_CONFIG_GLOBAL", "GIT_CONFIG_NOSYSTEM", "ARI_TRUST_CONFIG"] as const;

export async function createRepo(options: { initialise?: boolean } = {}): Promise<TestRepo> {
  const parent = realpathSync(mkdtempSync(join(tmpdir(), "ari-")));
  const root = join(parent, "repo");
  mkdirSync(root);
  const globalConfig = join(parent, "gitconfig");
  const globalIgnore = join(parent, "gitignore");
  writeFileSync(globalIgnore, "");
  writeFileSync(globalConfig, `[core]\n\texcludesFile = ${globalIgnore}\n`);

  const saved = ISOLATED_KEYS.map((key) => [key, process.env[key]] as const);
  process.env.GIT_CONFIG_GLOBAL = globalConfig;
  process.env.GIT_CONFIG_NOSYSTEM = "1";
  process.env.ARI_TRUST_CONFIG = "1";
  const env = { ...stringEnv(), GIT_CONFIG_GLOBAL: globalConfig, GIT_CONFIG_NOSYSTEM: "1" };

  const gitIn = (cwd: string, ...args: string[]): Promise<string> => runGit(cwd, env, args);
  const git = (...args: string[]): Promise<string> => gitIn(root, ...args);
  const write = (path: string, text: string): void => {
    const target = join(root, path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, text);
  };
  const repo: TestRepo = {
    commitAll: async (message) => {
      await git("add", "--all");
      await git("commit", "--quiet", "--allow-empty", "--message", message);
      return git("rev-parse", "HEAD");
    },
    dispose: () => {
      for (const [key, value] of saved) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
      rmSync(parent, { force: true, recursive: true });
    },
    env,
    git,
    gitIn,
    parent,
    read: (path) => readFileSync(join(root, path), "utf8"),
    root,
    write,
  };

  await git("init", "--quiet", "--initial-branch", "main");
  await git("config", "user.name", "Ari Tester");
  await git("config", "user.email", "ari@example.test");
  await git("config", "commit.gpgsign", "false");
  if (options.initialise === false) return repo;
  write(CONFIG_PATH, defaultConfigText());
  return repo;
}

export async function seededRepo(
  files: Record<string, string>,
  options: { initialise?: boolean } = {},
): Promise<TestRepo> {
  const repo = await createRepo(options);
  for (const [path, text] of Object.entries(files)) repo.write(path, text);
  await repo.commitAll("base");
  return repo;
}

export function perTestRepo(create: () => Promise<TestRepo>): TestRepo {
  let current: TestRepo | undefined;
  const live = (): TestRepo => {
    if (current === undefined) throw new Error("perTestRepo: the repository exists only while a test runs");
    return current;
  };
  beforeEach(async () => {
    current = await create();
  });
  afterEach(() => {
    current?.dispose();
  });
  return {
    commitAll: (message) => live().commitAll(message),
    dispose: () => live().dispose(),
    get env() {
      return live().env;
    },
    git: (...args) => live().git(...args),
    gitIn: (cwd, ...args) => live().gitIn(cwd, ...args),
    get parent() {
      return live().parent;
    },
    read: (path) => live().read(path),
    get root() {
      return live().root;
    },
    write: (path, text) => live().write(path, text),
  };
}

async function runGit(cwd: string, env: Record<string, string>, args: readonly string[]): Promise<string> {
  const { exitCode, stderr, stdout } = await runProcess(["git", ...args], { cwd, env });
  if (exitCode !== 0) throw new Error(`git ${args.join(" ")} failed in ${cwd}: ${stderr.trim()}`);
  return stdout.trim();
}

function stringEnv(): Record<string, string> {
  return Object.fromEntries(
    Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined),
  );
}
