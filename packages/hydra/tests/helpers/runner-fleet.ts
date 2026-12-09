import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { attempt } from "@r5n/cli-core";
import { API_URL_ENV, connectGitHub } from "../../src/github";
import { GitHubRunnerProvider } from "../../src/providers/GitHubRunnerProvider";
import type { HydraConfig, Profile, RunnerEntry } from "../../src/types";
import { runHydra } from "./cli";
import { type FakeGitHub, type FakeRoute, fakeGitHub } from "./fake-github";

export const GH_TOKEN = "gh-login-token";
export const REGISTRATION_TOKEN = "registration-secret";
export const REMOVAL_TOKEN = "removal-secret";
export const APP_TOKEN = "installation-secret";
export const INSTALLATION_ID = 42;
export const EXECUTABLE_MODE = 0o755;
export const VERSION = "1.2.3";
export const OLD_VERSION = "1.2.2";
export const STARTED_HOOK_KEY = "ACTIONS_RUNNER_HOOK_JOB_STARTED";
export const COMPLETED_HOOK_KEY = "ACTIONS_RUNNER_HOOK_JOB_COMPLETED";
export const SUCCESS = 0;
export const FAILURE = 1;
export const USAGE = 2;

const TOKEN_LIFETIME_MS = 3_600_000;
const roots: string[] = [];
const fakes: FakeGitHub[] = [];

export type Fleet = ReturnType<typeof fixture>;

export function script(path: string, source: string) {
  writeFileSync(path, source, { mode: EXECUTABLE_MODE });
}

export function fixture(extraRoute?: FakeRoute) {
  const root = mkdtempSync(join(tmpdir(), "hydra-lifecycle-"));
  roots.push(root);
  const bin = join(root, "bin");
  mkdirSync(bin);
  mkdirSync(join(root, ".hydra"));
  script(
    join(bin, "gh"),
    `#!/bin/sh\nif [ "$*" = "auth token --hostname github.com" ]; then echo ${GH_TOKEN}; else exit 1; fi\n`,
  );
  const api = fakeGitHub(async (request, url) => {
    const authorization = request.headers.get("authorization") ?? "";
    if (request.method === "POST" && url.pathname === `/app/installations/${INSTALLATION_ID}/access_tokens`) {
      return authorization.startsWith("Bearer eyJ")
        ? Response.json({ expires_at: new Date(Date.now() + TOKEN_LIFETIME_MS).toISOString(), token: APP_TOKEN })
        : Response.json({ message: "A JSON web token could not be decoded" }, { status: 401 });
    }
    if (authorization !== `Bearer ${GH_TOKEN}` && authorization !== `Bearer ${APP_TOKEN}`) {
      return Response.json({ message: "Bad credentials" }, { status: 401 });
    }
    const extra = await extraRoute?.(request, url);
    if (extra) return extra;
    if (url.pathname.endsWith("/refused/actions/runners/registration-token")) {
      return Response.json({ message: "Resource not accessible by integration" }, { status: 403 });
    }
    if (url.pathname === "/repos/actions/runner/releases/latest") return Response.json({ tag_name: `v${VERSION}` });
    const minted = url.pathname.match(/^\/repos\/example\/repo\/actions\/runners\/(registration|remove)-token$/)?.[1];
    if (request.method !== "POST" || !minted) return undefined;
    const token = minted === "registration" ? REGISTRATION_TOKEN : REMOVAL_TOKEN;
    return Response.json(
      { expires_at: new Date(Date.now() + TOKEN_LIFETIME_MS).toISOString(), token },
      { status: 201 },
    );
  });
  fakes.push(api);
  const profile: Profile = {
    directory: join(root, "runners"),
    name: "runner",
    numberOfMachines: 1,
    os: "osx",
    provider: "github",
    url: "https://github.com/example/repo",
  };
  const configPath = join(root, ".hydra/config.json");
  const config: HydraConfig = { defaultProfile: "default", profiles: { default: profile }, runners: [] };
  writeFileSync(configPath, JSON.stringify(config));
  return { api, bin, config, configPath, profile, root };
}

export function addDownload(root: string, version = VERSION) {
  const directory = join(root, ".hydra/shared/github", version);
  mkdirSync(join(directory, "bin"), { recursive: true });
  mkdirSync(join(directory, "externals"));
  writeFileSync(join(directory, "bin/Runner.Listener"), version);
  script(join(directory, "run.sh"), "#!/bin/sh\necho ready > started\nwhile true; do sleep 1; done\n");
  script(
    join(directory, "config.sh"),
    `#!/bin/sh
if [ "$(basename "$PWD")" = "$HYDRA_FAIL_ID" ]; then
  echo "registration service unavailable" >&2
  exit 1
fi
echo "$*" >> "$HYDRA_TEST_ROOT/config-args"
echo "\${ACTIONS_RUNNER_INPUT_TOKEN:-none}" >> "$HYDRA_TEST_ROOT/config-tokens"
if [ "$1" = remove ]; then
  rm .runner
else
  echo '{"gitHubUrl":"https://github.com/example/repo","agentName":"runner"}' > .runner
  echo 'LANG=C.UTF-8' >> .env
  if [ "$HYDRA_FAIL_AFTER_REGISTRATION" = true ]; then exit 1; fi
fi
`,
  );
  return directory;
}

export function startedHook(directory: string) {
  return join(directory, "hydra-hooks/job-started.sh");
}

export function hookLines(directory: string) {
  return `${STARTED_HOOK_KEY}=${startedHook(directory)}\n${COMPLETED_HOOK_KEY}=${join(directory, "hydra-hooks/job-completed.sh")}\n`;
}

export function addRunner(f: ReturnType<typeof fixture>, id: string, profileName = "default", version = OLD_VERSION) {
  const profile = f.config.profiles[profileName];
  if (!profile) throw new Error(`Missing test profile ${profileName}`);
  const directory = join(profile.directory, id);
  mkdirSync(join(directory, "bin"), { recursive: true });
  writeFileSync(join(directory, "bin/Runner.Listener"), version);
  const shared = join(f.root, ".hydra/shared/github", version);
  symlinkSync(join(shared, "externals"), join(directory, "externals"));
  writeFileSync(join(directory, ".runner"), JSON.stringify({ agentName: id, gitHubUrl: profile.url }));
  writeFileSync(join(directory, "config.sh"), readFileSync(join(f.root, ".hydra/shared/github", VERSION, "config.sh")));
  const entry: RunnerEntry = {
    createdAt: new Date().toISOString(),
    directory,
    id,
    name: id,
    profile: profileName,
    provider: "github",
    url: profile.url,
  };
  f.config.runners?.push(entry);
  writeFileSync(f.configPath, JSON.stringify(f.config));
  return directory;
}

export async function run(f: ReturnType<typeof fixture>, args: readonly string[], env: Record<string, string> = {}) {
  return runHydra(args, {
    cwd: f.root,
    env: {
      ...process.env,
      HOME: join(f.root, "user"),
      HYDRA_GITHUB_API_URL: f.api.url,
      HYDRA_HOME: join(f.root, ".hydra"),
      HYDRA_TEST_ROOT: f.root,
      PATH: `${f.bin}:${process.env.PATH}`,
      ...env,
    },
  });
}

export function provider(f: ReturnType<typeof fixture>) {
  const github = connectGitHub(undefined, { [API_URL_ENV]: f.api.url });
  return new GitHubRunnerProvider(f.profile, join(f.root, ".hydra/shared"), github);
}

const PID_FILE = /(?:^|\/)\.pid$/;
const SUPERVISOR_DIR = "/supervisor/";
const FIRST_PROCESS_ID = 1;

export function killStartedRunners(root: string): void {
  const files = readdirSync(root, { recursive: true }).map(String);
  for (const file of files.filter((name) => PID_FILE.test(name) && !`/${name}`.includes(SUPERVISOR_DIR))) {
    const pid = Number(readFileSync(join(root, file), "utf8"));
    if (!Number.isSafeInteger(pid) || pid <= FIRST_PROCESS_ID || pid === process.pid) continue;
    attempt(() => process.kill(-pid, "SIGKILL"));
  }
}

export async function cleanupFleets(): Promise<void> {
  await Promise.all(fakes.splice(0).map((fake) => fake.stop()));
  for (const root of roots.splice(0)) {
    killStartedRunners(root);
    rmSync(root, { force: true, recursive: true });
  }
}
