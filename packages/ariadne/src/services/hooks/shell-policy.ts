import { resolve } from "node:path";
import { ARI_DIRECTORY } from "../store";
import { canonicalPath, inside, type Project, type ProjectFinder } from "./projects";
import { baseName, everyCommand, gitCall, type ShellCommand, shellCommands } from "./shell-words";
import { type ShellStep, shellSteps, simpleWords } from "./shell-writes";
import type { HookDecision } from "./types";
import { writeProblems } from "./write-policy";

const APPROVE_REASON =
  "'ari approve' records a person's decision: a stage approval, an answer, an accepted contract or trust in the configured commands; ask a person to run it, and pass text that contains these words in a file, as in 'git commit -F <file>'";
const RESTORE_REASON =
  "'ari memory --restore' writes a snapshot's designs back over what a person may have approved; ask a person to run it";
const SIGNING_REASON =
  "'ari install --signing' chooses whose signatures CI trusts; ask a person to run it, and pass text that contains these words in a file, as in 'git commit -F <file>'";
const UNINSTALL_REASON =
  "'ari uninstall' and 'ari hooks uninstall' remove the hooks that guard this repository; ask a person to run them";
const COMMIT_REASON =
  "'git commit --no-verify' skips ari's pre-commit scope check; commit without --no-verify, -n or core.hooksPath, and fix what the check reports";
const ADVICE = "run it as a plain command with literal paths, or ask a person to run it";
const ARI_WORD = /(?:^|\/)(?:ari|ariadne)(?:@[^/]*)?$/;
const APPROVE = "approve";
const MEMORY = "memory";
const RESTORE_FLAG = "--restore";
const INSTALL = "install";
const SIGNING_FLAG = "--signing";
const UNINSTALL = "uninstall";
const HOOKS = "hooks";
const LEGACY_PEOPLE_ONLY: readonly (readonly [string, string?])[] = [
  ["trust"],
  ["amend"],
  ["resolve"],
  ["snapshot", "restore"],
];
const GIT = "git";
const COMMIT = "commit";
const CONFIG = "config";
const HOOKS_PATH = /^core\.hookspath$/i;
const HOOKS_PATH_SETTING = /^(?:--config-env=)?core\.hookspath=|^GIT_CONFIG_KEY_\d+=core\.hookspath$/i;
const CONFIG_UNSET = /^(?:--)?unset/;
const SKIPS_HOOKS = /^(?:--no-veri(?:f|fy)?|-[^-\smFcCtSu]*n\S*)$/;
const STATE_MENTION = /(?<![\w-])\.ari(?![\w.-])/;
const WORD_BREAK = /[\s'"`;&|()<>=,]+/;
const ACTIONS: readonly [RegExp, RegExp | null][] = [
  [/^(?:cp|dd|eval|ln|mkdir|mv|rm|rmdir|tee|touch|truncate|xargs)$/, null],
  [/^find$/, /^-(?:delete|exec(?:dir)?|ok(?:dir)?)$/],
  [/^git$/, /^(?:checkout|restore)$/],
  [/^sed$/, /^(?:-[a-zA-Z]*i|--in-place)/],
];
const SHELL = /^(?:ba|da|fi|k|z)?sh$/;
const SHELL_CODE = /^-[a-z]*c$/;
const INTERPRETER = /^(?:bun|deno|node|perl|php|python|ruby)[\d.]*$/;
const INTERPRETER_CODE = /^(?:-[a-zA-Z]*[ceEip]|--eval|--print)$/;

export async function shellDecision(projects: ProjectFinder, command: string, cwd: string): Promise<HookDecision> {
  const { directory, steps } = shellSteps(shellCommands(command), cwd);
  const home = [...new Set([...(await projects.governing(cwd)), ...(await projects.governing(directory))])];
  const forbidden = forbiddenReason(everyCommand(command));
  if (forbidden !== null && (home.length > 0 || (await namesProject(projects, command, cwd)))) {
    return { kind: "deny", reason: forbidden };
  }
  const problems = await writeProblems(
    projects,
    steps.flatMap(({ targets }) => targets),
  );
  if (problems.length > 0) return { kind: "deny", reason: [...new Set(problems)].join("; ") };
  const writer = steps.filter(({ resolved }) => !resolved).flatMap((step) => unresolvedWriter(step) ?? [])[0];
  const guarded = home.filter(({ fault, workspace }) => fault !== null || workspace?.task != null);
  const mention = writer === undefined ? null : mentioned(guarded, command, [cwd, directory]);
  if (mention === null) return { kind: "allow" };
  return {
    kind: "ask",
    reason: `the command mentions ${mention}, which ari protects, and ari does not resolve what its '${writer}' writes; ${ADVICE}`,
  };
}

function forbiddenReason(commands: readonly ShellCommand[]): string | null {
  if (commands.some((command) => runsAri(command, APPROVE))) return APPROVE_REASON;
  if (commands.some(restoresSnapshot)) return RESTORE_REASON;
  if (commands.some(setsUpSigning)) return SIGNING_REASON;
  const legacy = LEGACY_PEOPLE_ONLY.find(([subcommand, action]) =>
    commands.some((command) => runsAri(command, subcommand, action)),
  );
  if (legacy !== undefined) return legacyReason(legacy.filter((word) => word !== undefined).join(" "));
  if (commands.some((command) => runsAri(command, UNINSTALL) || runsAri(command, HOOKS, UNINSTALL))) {
    return UNINSTALL_REASON;
  }
  return commands.some(skipsHooks) ? COMMIT_REASON : null;
}

function legacyReason(path: string): string {
  return `'ari ${path}' is a decision that only a person makes in older ari versions; ask a person to run it`;
}

function restoresSnapshot(command: ShellCommand): boolean {
  return runsAriWithFlag(command, MEMORY, RESTORE_FLAG);
}

function setsUpSigning(command: ShellCommand): boolean {
  return runsAriWithFlag(command, INSTALL, SIGNING_FLAG);
}

function runsAriWithFlag({ words }: ShellCommand, subcommand: string, flag: string): boolean {
  return words.some((word, index) => {
    if (!ARI_WORD.test(word)) return false;
    const rest = words.slice(index + 1);
    if (rest.find((candidate) => !candidate.startsWith("-")) !== subcommand) return false;
    return rest.some((candidate) => candidate === flag || candidate.startsWith(`${flag}=`));
  });
}

async function namesProject(projects: ProjectFinder, command: string, cwd: string): Promise<boolean> {
  for (const word of new Set(command.split(WORD_BREAK))) {
    if ((await projects.governing(resolve(cwd, word))).length > 0) return true;
  }
  return false;
}

function runsAri({ words }: ShellCommand, subcommand: string, action?: string): boolean {
  return words.some((word, index) => {
    if (!ARI_WORD.test(word)) return false;
    const [first, ...rest] = words.slice(index + 1).filter((candidate) => !candidate.startsWith("-"));
    return first === subcommand && (action === undefined || rest.includes(action));
  });
}

function skipsHooks({ words }: ShellCommand): boolean {
  if (words.some((word) => HOOKS_PATH_SETTING.test(word))) return true;
  return words.some((word, index) => {
    const call = baseName(word) === GIT ? gitCall(words.slice(index + 1)) : null;
    if (call?.subcommand === CONFIG) return setsHooksPath(call.args);
    return call?.subcommand === COMMIT && call.args.some((arg) => SKIPS_HOOKS.test(arg));
  });
}

function setsHooksPath(args: readonly string[]): boolean {
  const key = args.findIndex((arg) => HOOKS_PATH.test(arg));
  return key !== -1 && (key < args.length - 1 || args.some((arg) => CONFIG_UNSET.test(arg)));
}

function unresolvedWriter({ command, hiddenOutput }: ShellStep): string | null {
  const [program] = simpleWords(command);
  const words = command.words.flatMap((word) => word.split(WORD_BREAK)).filter((word) => word.length > 0);
  const writer = words.map(baseName).find((name, index) => mayWrite(name, program, words, index + 1));
  return writer ?? (hiddenOutput ? ">" : null);
}

function mayWrite(name: string, program: string | undefined, words: readonly string[], next: number): boolean {
  const action = ACTIONS.find(([pattern]) => pattern.test(name))?.[1];
  if (action === null) return true;
  if (action !== undefined) return words.slice(next).some((word) => action.test(word));
  const shell = SHELL.test(name);
  if (!shell && !INTERPRETER.test(name)) return false;
  const rest = words.slice(next);
  const operand = rest.findIndex((word) => !word.startsWith("-"));
  if (operand === -1 && name === program) return true;
  return shell
    ? rest.some((word) => SHELL_CODE.test(word))
    : rest.slice(0, operand === -1 ? rest.length : operand).some((word) => INTERPRETER_CODE.test(word));
}

function mentioned(projects: readonly Project[], command: string, bases: readonly string[]): string | null {
  if (projects.length > 0 && STATE_MENTION.test(command)) return ARI_DIRECTORY;
  const words = new Set(command.split(WORD_BREAK));
  for (const { root, workspace } of projects) {
    const locked = Object.keys(workspace?.task?.record.lockHashes ?? {});
    const names = new Set(locked.map(baseName));
    for (const word of [...words].filter((candidate) => names.has(baseName(candidate)))) {
      const files = [root, ...bases].map((base) => inside(root, canonicalPath(resolve(base, word))));
      const file = files.find((candidate) => candidate !== null && locked.includes(candidate));
      if (file !== undefined) return file;
    }
  }
  return null;
}
