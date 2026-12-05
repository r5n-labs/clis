import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const EXECUTABLE_MODE = 0o755;
const SSH_HOST = "git@sisyphus.test";
const REPOSITORY = "acme/widgets.git";
const UNREACHABLE_EXIT_CODE = 255;

export type RecordingSsh = { calls: () => string[]; setReachable: (reachable: boolean) => void };

export async function routeThroughRecordingSsh(root: string, remote: string): Promise<RecordingSsh> {
  const script = join(root, ".git/recording-ssh");
  const log = join(root, ".git/ssh-calls.log");
  const unreachable = join(root, ".git/ssh-unreachable");
  writeFileSync(log, "");
  writeFileSync(
    script,
    [
      "#!/bin/sh",
      `printf 'args=%s prompt=%s gcm=%s\\n' "$*" "$GIT_TERMINAL_PROMPT" "$GCM_INTERACTIVE" >> '${log}'`,
      `if [ -e '${unreachable}' ]; then`,
      '  echo "ssh: connect to host sisyphus.test: Network is unreachable" >&2',
      `  exit ${UNREACHABLE_EXIT_CODE}`,
      "fi",
      "while :; do",
      '  case "$1" in -o|-p|-l|-i) shift 2 ;; -*) shift ;; *) break ;; esac',
      "done",
      'case "$1 $2" in',
      `  "${SSH_HOST} git-upload-pack '${REPOSITORY}'") exec git upload-pack '${remote}' ;;`,
      `  "${SSH_HOST} git-receive-pack '${REPOSITORY}'") exec git receive-pack '${remote}' ;;`,
      "esac",
      'echo "unexpected ssh invocation: $*" >&2',
      "exit 1",
      "",
    ].join("\n"),
    { mode: EXECUTABLE_MODE },
  );
  await Bun.$`git remote set-url origin ${`${SSH_HOST}:${REPOSITORY}`}`.cwd(root).quiet();
  await Bun.$`git config core.sshCommand ${script}`.cwd(root).quiet();
  await Bun.$`git config protocol.ssh.allow always`.cwd(root).quiet();
  await Bun.$`git config ssh.variant ssh`.cwd(root).quiet();
  return {
    calls: () => readFileSync(log, "utf-8").split("\n").filter(Boolean),
    setReachable: (reachable) => {
      if (reachable) rmSync(unreachable, { force: true });
      else writeFileSync(unreachable, "");
    },
  };
}

export function findPromptingCalls(calls: readonly string[]): string[] {
  return calls.filter((call) => !call.startsWith("args=-o BatchMode=yes ") || !call.endsWith(" prompt=0 gcm=never"));
}
