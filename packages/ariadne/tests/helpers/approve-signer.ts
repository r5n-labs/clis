import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { cliEnv } from "./cli";
import type { TestRepo } from "./git-repo";

const EXECUTABLE_MODE = 0o755;

export const SIGNER_REFUSED = "the key was pulled out";

export async function signerThat(repo: TestRepo, turn: number, act: string, program = "ssh-keygen"): Promise<void> {
  const path = join(repo.parent, "counting-signer");
  const count = join(repo.parent, "signatures.count");
  writeFileSync(count, "0\n");
  const script = [
    "#!/bin/sh",
    'if [ "$2" = "sign" ]; then',
    `  turn=$(($(cat '${count}') + 1))`,
    `  echo "$turn" > '${count}'`,
    `  if [ "$turn" = "${turn}" ]; then ${act}; fi`,
    "fi",
    `exec '${program}' "$@"`,
    "",
  ];
  writeFileSync(path, script.join("\n"));
  chmodSync(path, EXECUTABLE_MODE);
  await repo.git("config", "--global", "gpg.ssh.program", path);
}

export function gitThatActsOnce(repo: TestRepo, condition: string, act: string): Record<string, string> {
  const directory = join(repo.parent, "acting-git");
  const acted = join(directory, "acted");
  mkdirSync(directory, { recursive: true });
  const script = [
    "#!/bin/sh",
    `if [ ! -e '${acted}' ] && ${condition}; then : > '${acted}'; ${act}; fi`,
    `exec '${Bun.which("git")}' "$@"`,
    "",
  ];
  writeFileSync(join(directory, "git"), script.join("\n"));
  chmodSync(join(directory, "git"), EXECUTABLE_MODE);
  return { PATH: `${directory}:${cliEnv(repo).PATH}` };
}

export function refusal(): string {
  return `echo '${SIGNER_REFUSED}' >&2; exit 1`;
}

export function replacing(path: string, from: string, to: string): string {
  return `sed -i.bak 's/${from}/${to}/g' '${path}' && rm -f '${path}.bak'`;
}
