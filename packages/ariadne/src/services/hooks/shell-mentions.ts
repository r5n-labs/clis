import { isAbsolute, join, resolve } from "node:path";
import { ARI_DIRECTORY, isAriPath } from "../store";
import { canonicalPath, inside, type Project, type ProjectFinder } from "./projects";
import { fedRunner, feedsLater, flowOf, isQuiet, runnerScript, type Token, tokensOf } from "./shell-flow";
import {
  type AriName,
  ariName,
  childNames,
  expandNames,
  type Place,
  type Placed,
  type PlaceStart,
  placeCommands,
  placeWithin,
  readings,
  startAt,
  workTreePlace,
} from "./shell-places";
import { baseName, gitCall, SHELL, SHELL_CODE, type ShellCommand, shellCommands } from "./shell-words";
import {
  copySources,
  gitTree,
  isDirectoryCommand,
  isOption,
  isReader,
  type Runner,
  runnerOf,
  SED_SUBSTITUTION,
  sedParts,
  sedScripts,
  simpleWords,
  transferredPaths,
} from "./shell-writes";
import { ANY_FILE, isProtectedState } from "./write-policy";

export type Mention = { kind: "state" | "locked"; path: string; task: string | null };
export type Found = { mention: Mention; writer: string };
type MentionContext = { cwd: string; directory: string; guarded: readonly Project[]; writer: string | null };
type Text = { text: string; code: boolean; verbatim: boolean };
type Counted = { placed: Placed; place: Place; tokens: Token[]; checked: boolean };
type Shell = { text: string; start: PlaceStart };
type ShellParts = { code: Shell[]; words: string[]; documents: boolean };
type ShellInput = { flow: number | null; quiet: boolean; runner: Runner | null; roots: readonly string[] };
type Inline = { text: string; words: string[]; documents: boolean; same: boolean };
type Launch = { shell: Placed; runner: Runner; nested: boolean; same: boolean; roots: readonly string[] };

const PLAIN_PREFIX = /^(?:\/?(?:[\w.@-]+\/)+)?$/;
const CURRENT_PREFIX = "./";
const GLOB = /[*?[]/;
const UNEXPANDED = /[$`]/;
const SHOWN_SEGMENT = /^[\w.@+%~*?[\]-]+$/;
const DESIGNS_PREFIX = `${ARI_DIRECTORY}/designs/`;
const CONTRACT = /^\.ari\/tasks\/[^/]*\.md$/i;
const SEGMENT_SEPARATOR = "/";
const WORD_SEPARATOR = " ";
const TEE = "tee";
const CP = "cp";
const SED = "sed";
const GIT = "git";
const EVAL = "eval";
const TRANSFERS = new Set([CP, "ln", "mv"]);
const SHELL_DEPTH = 3;
const NO_SHELL: ShellParts = { code: [], documents: false, words: [] };
const ENV = "env";
const ASSIGNMENT = /^[A-Za-z_]\w*\+?=/;
const GIT_WORK_TREE = "GIT_WORK_TREE";
const GIT_DIR = "GIT_DIR";
const REFERENCE = "$";

export async function mentionOf(
  projects: ProjectFinder,
  commands: readonly ShellCommand[],
  context: MentionContext,
): Promise<Found | null> {
  const roots = context.guarded.map(({ root }) => root);
  const placed = placeCommands(commands, startAt(context.cwd, roots));
  const writer = context.writer ?? fedRunner(placed);
  if (writer === null) return null;
  const counted = countList(placed, roots, 0);
  for (const entry of counted) {
    const mention = (await tokenState(projects, entry, context)) ?? (await placeState(projects, entry, context));
    if (mention !== null) return { mention, writer };
  }
  for (const entry of counted) {
    const mention = lockedMention(entry, context);
    if (mention !== null) return { mention, writer };
  }
  return null;
}

export function mentionReason({ kind, path, task }: Mention, writer: string): string {
  return kind === "state"
    ? `the command names ${path}, which only ari writes, and ari does not resolve what its '${writer}' writes; read ari's state with 'ari task <id> --json', 'ari next --json', 'ari context', cat or jq, change a design or a contract with your editor tool, or ask a person to run the command`
    : `the command names ${path}, which task "${task}" locks, and ari does not resolve what its '${writer}' writes; run it with literal paths so that ari can check it, or ask a person to run it`;
}

function countList(placed: readonly Placed[], roots: readonly string[], depth: number): Counted[] {
  return placed.flatMap((_, index) => countAt(placed, index, roots, depth));
}

function countAt(placed: readonly Placed[], index: number, roots: readonly string[], depth: number): Counted[] {
  const entry = placed[index];
  if (entry === undefined) return [];
  const { command } = entry;
  const [name = "", ...args] = simpleWords(command);
  const place = name === GIT ? gitPlace(entry, args) : entry.place;
  const texts = (code: boolean, list: readonly string[]): Text[] =>
    list.map((text) => ({ code, text, verbatim: command.verbatim.includes(text) }));
  const always = [...texts(false, [...command.outputs, ...command.inputs]), ...texts(true, command.expanded)];
  const counted = (list: readonly Text[], checked: boolean): Counted => ({
    checked,
    place,
    placed: entry,
    tokens: list.flatMap(({ code, text, verbatim }) => tokensOf(verbatim ? text : expandNames(text, entry), code)),
  });
  if (isDirectoryCommand(command)) return [counted(always, false)];
  const flow = flowOf(placed, index);
  const feeds = feedsLater(placed, index, flow.outputs);
  const quiet = !entry.nested && flow.onward === null && !feeds;
  if (quiet && isReader(command)) return [counted(always, always.length > 0)];
  const runner = runnerOf(command);
  const onward = flow.onward === null ? undefined : placed[flow.onward];
  const code = runner !== null || feeds || (onward !== undefined && runnerOf(onward.command) !== null);
  const words = texts(code, command.words);
  if (quiet && name === TEE) return [counted([...always, ...words], true)];
  const input = { flow: flow.onward, quiet, roots, runner };
  const shell = depth < SHELL_DEPTH ? shellParts(placed, index, input) : NO_SHELL;
  const own = without(words, shell.words, ({ text }) => text);
  const documents = shell.documents ? [] : texts(code, command.documents);
  const paths = texts(false, TRANSFERS.has(name) ? transferredPaths(args) : []);
  const result = counted([...always, ...withoutData(own, name, args), ...paths, ...documents], true);
  return [result, ...shell.code.flatMap((code) => countShell(code, roots, depth))];
}

function withoutData(texts: readonly Text[], name: string, args: readonly string[]): Text[] {
  if (name === CP) return without(texts, copySources(args), ({ text }) => text);
  if (name !== SED) return [...texts];
  const scripts = sedScripts(args);
  const data = scripts.filter((script) => SED_SUBSTITUTION.test(script));
  return without(texts, data, ({ text }) => text).flatMap((entry) => {
    const parts = scripts.includes(entry.text) ? sedParts(entry.text) : null;
    return parts === null ? [entry] : parts.map((text) => ({ ...entry, text }));
  });
}

function without<T>(items: readonly T[], data: readonly string[], textOf: (item: T) => string): T[] {
  const left = [...data];
  return items.filter((item) => {
    const at = left.indexOf(textOf(item));
    if (at !== -1) left.splice(at, 1);
    return at === -1;
  });
}

function shellParts(placed: readonly Placed[], index: number, input: ShellInput): ShellParts {
  const { flow, quiet, roots, runner } = input;
  const entry = placed[index];
  if (entry === undefined) return NO_SHELL;
  const { documents } = entry.command;
  if (runner !== null) {
    const inline = inlineCode(runner, entry);
    const launch = { nested: !quiet, roots, runner, same: inline?.same ?? false, shell: entry };
    if (inline !== null) {
      return { code: [launched(launch, inline.text)], documents: inline.documents, words: inline.words };
    }
    if (!readsScript(runner)) return NO_SHELL;
    return { code: documents.map((text) => launched(launch, outerText(text, entry))), documents: true, words: [] };
  }
  const target = flow === null ? undefined : placed[flow];
  const piped = target === undefined ? null : runnerOf(target.command);
  if (flow === null || target === undefined || piped === null || !readsScript(piped)) return NO_SHELL;
  if (!isReader(entry.command)) return NO_SHELL;
  const launch = { nested: !isQuiet(placed, flow), roots, runner: piped, same: false, shell: target };
  return { code: documents.map((text) => launched(launch, outerText(text, entry))), documents: true, words: [] };
}

function launched({ nested, roots, runner, same, shell }: Launch, text: string): Shell {
  const { assigned, inherits } = inheritedPrefix(shell.command, runner);
  const names = same ? shell : childNames(shell, assigned, inherits);
  return { start: { exported: names.exported, names: names.names, nested, place: shell.place, roots }, text };
}

function inheritedPrefix({ words }: ShellCommand, { rest }: Runner): { assigned: string[]; inherits: boolean } {
  const before = words.slice(0, words.length - rest.length - 1);
  const at = before.indexOf(ENV);
  return {
    assigned: before.filter((word) => ASSIGNMENT.test(word)),
    inherits: at === -1 || !before.slice(at + 1).some(isOption),
  };
}

function outerText(text: string, source: Placed): string {
  return source.command.verbatim.includes(text) ? text : expandNames(text, source);
}

function inlineCode({ name, rest }: Runner, entry: Placed): Inline | null {
  if (name === EVAL) {
    const text = rest.map((word) => outerText(word, entry)).join(WORD_SEPARATOR);
    return { documents: false, same: true, text, words: rest };
  }
  if (!SHELL.test(name)) return null;
  const flag = rest.findIndex((word) => SHELL_CODE.test(word));
  const text = flag === -1 ? undefined : rest.slice(flag + 1).find((word) => !isOption(word));
  return text === undefined ? null : { documents: false, same: false, text: outerText(text, entry), words: [text] };
}

function readsScript(runner: Runner): boolean {
  return SHELL.test(runner.name) && !hasInlineCode(runner) && runnerScript(runner) === undefined;
}

function hasInlineCode({ name, rest }: Runner): boolean {
  return name === EVAL || (SHELL.test(name) && rest.some((word) => SHELL_CODE.test(word)));
}

function countShell({ start, text }: Shell, roots: readonly string[], depth: number): Counted[] {
  return countList(placeCommands(shellCommands(text), start), roots, depth + 1);
}

function gitPlace(entry: Placed, args: readonly string[]): Place {
  const call = gitCall(args);
  if (call === null) return entry.place;
  const place = call.directories.reduce(
    (moved, directory) => placeWithin(moved, expandNames(directory, entry)),
    entry.place,
  );
  const tree = gitTree(entry.command, call);
  const workTree = tree.workTree ?? exportedValue(entry, GIT_WORK_TREE);
  if (workTree !== null) return workTreePlace(place, expandNames(workTree, entry));
  return tree.gitDirectory || entry.exported.has(GIT_DIR) ? { ...place, unknown: true } : place;
}

function exportedValue({ exported, names }: Placed, name: string): string | null {
  return exported.has(name) ? (names.get(name) ?? `${REFERENCE}${name}`) : null;
}

async function tokenState(projects: ProjectFinder, entry: Counted, context: MentionContext): Promise<Mention | null> {
  let bases: readonly string[] | null = null;
  for (const token of entry.tokens) {
    const name = ariName(token.value, !token.code);
    if (name === null) continue;
    if (relativeCode(token, name)) bases ??= await codeBases(projects, entry.tokens);
    for (const path of stateReadings(token, name, entry.place, context, bases ?? [])) {
      const mention = await stateAt(projects, path, context);
      if (mention !== null) return mention;
    }
  }
  return null;
}

function relativeCode({ code }: Token, { prefix }: AriName): boolean {
  return code && (prefix === "" || prefix === CURRENT_PREFIX);
}

async function codeBases(projects: ProjectFinder, tokens: readonly Token[]): Promise<string[]> {
  const roots = new Set<string>();
  const absolute = tokens.filter(({ code, value }) => code && isAbsolute(value) && !UNEXPANDED.test(value));
  for (const path of new Set(absolute.map(({ value }) => value))) {
    for (const project of await projects.governing(canonicalPath(path))) {
      if (guards(project)) roots.add(project.root);
    }
  }
  return [...roots];
}

function stateReadings(
  token: Token,
  name: AriName,
  place: Place,
  context: MentionContext,
  bases: readonly string[],
): string[] {
  const { loose, prefix, suffix } = name;
  const path = `${prefix}${suffix}`;
  const relative = relativeCode(token, name);
  const conservative =
    loose ||
    !PLAIN_PREFIX.test(prefix) ||
    token.glued ||
    (!isAbsolute(path) && place.unknown) ||
    (relative && place.directories.some((directory) => insideGuarded(directory, context)));
  const roots = [...(conservative ? context.guarded.map(({ root }) => root) : []), ...(relative ? bases : [])];
  return [...readings(path, place), ...roots.map((root) => join(root, suffix))];
}

function insideGuarded(directory: string, { guarded }: MentionContext): boolean {
  const target = canonicalPath(directory);
  return guarded.some(({ root }) => inside(root, target) !== null);
}

async function stateAt(projects: ProjectFinder, path: string, context: MentionContext): Promise<Mention | null> {
  const target = canonicalPath(path);
  for (const project of await projects.governing(target)) {
    const file = guards(project) ? inside(project.root, target) : null;
    if (file !== null && namesState(file)) return stateMention(project, file, context);
  }
  return null;
}

async function placeState(projects: ProjectFinder, entry: Counted, context: MentionContext): Promise<Mention | null> {
  if (!entry.checked) return null;
  for (const directory of entry.place.directories) {
    const target = canonicalPath(directory);
    for (const project of await projects.governing(target)) {
      const file = guards(project) ? inside(project.root, target) : null;
      if (file === null) continue;
      if (holdsState(file)) return stateMention(project, file, context);
      if (!isAriPath(file) && !isAriPath(file.toLowerCase())) continue;
      for (const { value } of entry.tokens) {
        if (isAbsolute(value) || UNEXPANDED.test(value)) continue;
        const named = inside(project.root, canonicalPath(resolve(target, value)));
        if (named !== null && namesState(named)) return stateMention(project, named, context);
      }
    }
  }
  return null;
}

function lockedMention({ place, placed, tokens }: Counted, context: MentionContext): Mention | null {
  for (const project of context.guarded) {
    const task = project.workspace?.task ?? null;
    if (task === null) continue;
    const locked = Object.keys(task.record.lockHashes);
    const names = new Set(locked.map(baseName));
    const bases = [project.root, ...place.directories, ...placed.place.directories, context.cwd, context.directory];
    for (const { value } of tokens.filter((token) => names.has(baseName(token.value)))) {
      const files = bases.map((base) => inside(project.root, canonicalPath(resolve(base, value))));
      const file = files.find((candidate) => candidate !== null && locked.includes(candidate));
      if (file != null) return { kind: "locked", path: file, task: task.contract.id };
    }
  }
  return null;
}

function guards({ fault, workspace }: Project): boolean {
  return fault !== null || workspace?.task != null;
}

function stateMention(project: Project, file: string, { guarded }: MentionContext): Mention {
  const shown = shownPath(file);
  return { kind: "state", path: guarded.includes(project) ? shown : join(project.root, shown), task: null };
}

function shownPath(file: string): string {
  const segments = file.split(SEGMENT_SEPARATOR);
  const cut = segments.findIndex((segment, at) => at > 0 && !SHOWN_SEGMENT.test(segment));
  return cut === -1 ? file : segments.slice(0, cut).join(SEGMENT_SEPARATOR);
}

function namesState(file: string): boolean {
  return GLOB.test(file) ? [file, file.toLowerCase()].some(globNamesState) : protects(file);
}

function globNamesState(file: string): boolean {
  if (!isAriPath(file)) return false;
  return !file.slice(0, file.search(GLOB)).startsWith(DESIGNS_PREFIX) && !CONTRACT.test(file);
}

function protects(file: string): boolean {
  return [file, file.toLowerCase()].some((name) => isProtectedState(name) && isProtectedState(join(name, ANY_FILE)));
}

function holdsState(file: string): boolean {
  return [file, file.toLowerCase()].some((name) => isProtectedState(join(name, ANY_FILE)));
}
