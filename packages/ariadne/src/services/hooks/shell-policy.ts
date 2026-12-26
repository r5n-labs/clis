import { resolve } from "node:path";
import { approveReason, opensDialogOnly } from "./approve-policy";
import { commandLines, homeShellProblem } from "./home-guard";
import type { ProjectFinder } from "./projects";
import { mentionOf, mentionReason } from "./shell-mentions";
import {
  baseName,
  everyCommand,
  gitCall,
  INTERPRETER,
  SHELL,
  SHELL_CODE,
  type ShellCommand,
  shellCommands,
} from "./shell-words";
import { runnerOf, type ShellStep, shellSteps, simpleWords } from "./shell-writes";
import type { HookDecision } from "./types";
import { writeProblems } from "./write-policy";

const RESTORE_REASON =
  "'ari memory --restore' writes a snapshot's designs back over what a person may have approved; ask a person to run it";
const SIGNING_REASON =
  "'ari install --signing' chooses whose signatures CI trusts; ask a person to run it, and pass text that contains these words in a file, as in 'git commit -F <file>'";
const PRESENCE_REASON =
  "'ari install --presence' and 'ari uninstall --presence' decide whether agents may start the approval dialog; ask a person to run them, and pass text that contains these words in a file, as in 'git commit -F <file>'";
const UNINSTALL_REASON =
  "'ari uninstall' and 'ari hooks uninstall' remove the hooks that guard this repository; ask a person to run them";
const PERSONAL_REASON =
  "'ari install --scope user' and 'ari uninstall --scope user' change files in the person's home directory, and apply only from a terminal; ask a person to run them, and use --dry-run to see the plan";
const UPDATE_REASON =
  "'ari update --apply' replaces the ari that every hook and gate runs, and applies only from a terminal; ask a person to run it, and use 'ari update --dry-run' to see the command";
const COMMIT_REASON =
  "'git commit --no-verify' skips ari's pre-commit scope check; commit without --no-verify, -n or core.hooksPath, and fix what the check reports";
const ARI_WORD = /(?:^|\/)(?:ari|ariadne)(?:@[^/]*)?$/;
const APPROVE = "approve";
const MEMORY = "memory";
const RESTORE_FLAG = "--restore";
const INSTALL = "install";
const SIGNING_FLAG = "--signing";
const PRESENCE_FLAG = "--presence";
const UNINSTALL = "uninstall";
const HOOKS = "hooks";
const SCOPE_FLAG = "--scope";
const USER_SCOPE = "user";
const INSTALL_PREVIEWS: readonly string[] = ["--dry-run", "-d", "--check"];
const UNINSTALL_PREVIEWS: readonly string[] = ["--dry-run", "-d"];
const UPDATE = "update";
const APPLY_FLAG = "--apply";
const UPDATE_PREVIEWS: readonly string[] = ["--dry-run", "-d"];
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
const WORD_BREAK = /[\s'"`;&|()<>=,]+/;
const ACTIONS: readonly [RegExp, RegExp | null][] = [
  [/^(?:cp|dd|eval|ln|mkdir|mv|rm|rmdir|tee|touch|truncate|xargs)$/, null],
  [/^find$/, /^-(?:delete|exec(?:dir)?|ok(?:dir)?)$/],
  [/^git$/, /^(?:checkout|restore)$/],
  [/^sed$/, /^(?:-[a-zA-Z]*i|--in-place)/],
];
const INTERPRETER_CODE = /^(?:-[a-zA-Z]*[ceEipr]|--eval|--print)$/;

export async function shellDecision(projects: ProjectFinder, command: string, cwd: string): Promise<HookDecision> {
  const commands = shellCommands(command);
  const { directory, steps } = shellSteps(commands, cwd);
  const every = everyCommand(command);
  const personal = personalReason(commandLines(command));
  if (personal !== null) return { kind: "deny", reason: personal };
  const home = [...new Set([...(await projects.governing(cwd)), ...(await projects.governing(directory))])];
  const forbidden = opensDialogOnly(command) ? null : forbiddenReason(every);
  if (forbidden !== null && (home.length > 0 || (await namesProject(projects, command, cwd)))) {
    return { kind: "deny", reason: forbidden };
  }
  const ownFiles = await homeShellProblem(projects, command, cwd);
  if (ownFiles !== null) return { kind: "deny", reason: ownFiles };
  const problems = await writeProblems(
    projects,
    steps.flatMap(({ targets }) => targets),
  );
  if (problems.length > 0) return { kind: "deny", reason: [...new Set(problems)].join("; ") };
  const writer = steps.filter(({ resolved }) => !resolved).flatMap((step) => unresolvedWriter(step) ?? [])[0];
  const guarded = home.filter(({ fault, workspace }) => fault !== null || workspace?.task != null);
  const found = await mentionOf(projects, commands, { cwd, directory, guarded, writer: writer ?? null });
  if (found === null) return { kind: "allow" };
  return { kind: "deny", reason: mentionReason(found.mention, found.writer) };
}

function forbiddenReason(commands: readonly ShellCommand[]): string | null {
  if (commands.some((command) => runsAri(command, APPROVE))) return approveReason();
  if (commands.some(restoresSnapshot)) return RESTORE_REASON;
  if (commands.some(setsUpSigning)) return SIGNING_REASON;
  if (commands.some(changesPresence)) return PRESENCE_REASON;
  const legacy = LEGACY_PEOPLE_ONLY.find(([subcommand, action]) =>
    commands.some((command) => runsAri(command, subcommand, action)),
  );
  if (legacy !== undefined) return legacyReason(legacy.filter((word) => word !== undefined).join(" "));
  if (commands.some((command) => runsAri(command, UNINSTALL) || runsAri(command, HOOKS, UNINSTALL))) {
    return UNINSTALL_REASON;
  }
  return commands.some(skipsHooks) ? COMMIT_REASON : null;
}

function personalReason(commands: readonly ShellCommand[]): string | null {
  const changes = commands.some(
    (command) => changesHome(command, INSTALL, INSTALL_PREVIEWS) || changesHome(command, UNINSTALL, UNINSTALL_PREVIEWS),
  );
  if (changes) return PERSONAL_REASON;
  if (commands.some(changesPresence)) return PRESENCE_REASON;
  return commands.some(appliesUpdate) ? UPDATE_REASON : null;
}

function appliesUpdate({ words }: ShellCommand): boolean {
  return words.some((word, index) => {
    if (!ARI_WORD.test(word)) return false;
    const rest = words.slice(index + 1);
    if (rest.find((candidate) => !candidate.startsWith("-")) !== UPDATE) return false;
    const applies = rest.some((candidate) => candidate === APPLY_FLAG || candidate.startsWith(`${APPLY_FLAG}=`));
    return applies && !rest.some((candidate) => UPDATE_PREVIEWS.includes(candidate));
  });
}

function changesHome({ words }: ShellCommand, subcommand: string, previews: readonly string[]): boolean {
  return words.some((word, index) => {
    if (!ARI_WORD.test(word)) return false;
    const rest = words.slice(index + 1);
    if (rest.find((candidate) => !candidate.startsWith("-")) !== subcommand) return false;
    const user = rest.some(
      (candidate, at) =>
        candidate === `${SCOPE_FLAG}=${USER_SCOPE}` || (candidate === SCOPE_FLAG && rest[at + 1] === USER_SCOPE),
    );
    return user && !rest.some((candidate) => previews.includes(candidate));
  });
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

function changesPresence(command: ShellCommand): boolean {
  return [INSTALL, UNINSTALL].some((subcommand) => runsAriWithFlag(command, subcommand, PRESENCE_FLAG));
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
  const program = runnerOf(command)?.name ?? simpleWords(command)[0];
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
