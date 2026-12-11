import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { cliEnv } from "./cli";
import type { TestRepo } from "./git-repo";
import { answer } from "./review";

export type OpencodeStub = {
  env: Record<string, string>;
  argv: () => string[];
  listing: () => string[];
  copied: (path: string) => string;
};

export const OPENCODE_TASK_COMMAND = ["opencode", "run", "--standalone", "--agent", "build", "{prompt}"];
export const OPENCODE_REVIEW_COMMAND = ["opencode", "run", "--standalone", "--agent", "plan", "{prompt}"];
export const PASS_VERDICT = '{"verdict":"pass","findings":[]}';

const EXECUTABLE_MODE = 0o755;
const AGENT_POSITION = 4;
const NUL = "\0";

export function opencodeStub(repo: TestRepo): OpencodeStub {
  const directory = join(repo.parent, "opencode-stub");
  const argvFile = join(repo.parent, "opencode-argv");
  const listingFile = join(repo.parent, "opencode-listing");
  const copy = join(repo.parent, "opencode-copy");
  mkdirSync(directory, { recursive: true });
  const script = [
    "#!/bin/sh",
    `printf '%s\\0' "$@" > '${argvFile}'`,
    `find . -name .git -prune -o -print > '${listingFile}'`,
    `if [ "$${AGENT_POSITION}" = plan ]; then`,
    `  rm -rf '${copy}' && cp -R . '${copy}'`,
    `  ${answer(PASS_VERDICT)}`,
    "else",
    "  mkdir -p src && echo done > src/feature.txt",
    "fi",
    "",
  ].join("\n");
  const binary = join(directory, "opencode");
  writeFileSync(binary, script);
  chmodSync(binary, EXECUTABLE_MODE);
  return {
    argv: () => (existsSync(argvFile) ? readFileSync(argvFile, "utf8").split(NUL).slice(0, -1) : []),
    copied: (path) => readFileSync(join(copy, path), "utf8"),
    env: { PATH: `${directory}:${cliEnv(repo).PATH}` },
    listing: () =>
      readFileSync(listingFile, "utf8")
        .split("\n")
        .filter((line) => line.length > 0)
        .map((path) => path.replace(/^\.\//, "")),
  };
}
