import { lstatSync, readdirSync, readFileSync, readlinkSync, realpathSync, type Stats } from "node:fs";
import { dirname, isAbsolute, join } from "node:path";
import { type ToolchainLayout, toolchainLayout } from "./layout";

export type ToolchainFinding = { detail: string; fix: string; path: string };

export type ToolchainReport = {
  files: number;
  findings: ToolchainFinding[];
  installed: boolean;
  manifest: string;
  unreadable: string[];
};

export type WalkOptions = { layout?: ToolchainLayout; owners?: readonly number[]; pathDirs?: readonly string[] };

type Walker = { check(path: string): void; findings: ToolchainFinding[]; owners: readonly number[] };

const ROOT_UID = 0;
const GROUP_OR_OTHER_WRITABLE = 0o022;
const PERMISSION_BITS = 0o7777;
const SOFTNET_MODE = 0o4750;
const MANIFEST_LINE = /^([0-9a-f]{64}) [ *](\/.*)$/;
const OCTAL = 8;
const MAX_LINKS = 32;
const RESTORE_HINT = "Run the install script from hydra toolchain print --script again";

export async function walkToolchain(options: WalkOptions = {}): Promise<ToolchainReport> {
  const layout = options.layout ?? toolchainLayout();
  const walker = pathWalker(options.owners ?? [ROOT_UID]);
  const manifest = readManifest(layout.manifest);
  if (manifest === undefined) {
    return { files: 0, findings: [], installed: false, manifest: layout.manifest, unreadable: [] };
  }

  walker.check(layout.manifest);
  walker.findings.push(...manifest.problems);
  for (const path of requiredFiles(layout)) {
    if (!manifest.entries.has(path)) {
      walker.findings.push({ detail: "is not in the recorded checksums", fix: RESTORE_HINT, path });
    }
  }
  const { files, unreadable } = await checkEntries(manifest.entries, walker);
  softnetFindings(layout.softnet, walker);
  for (const directory of options.pathDirs ?? writablePathDirs(layout)) pathDirectory(directory, walker);
  return { files, findings: dedupe(walker.findings), installed: true, manifest: layout.manifest, unreadable };
}

function writablePathDirs(layout: ToolchainLayout): string[] {
  return [join(layout.prefix, "bin"), join(layout.containerRoot, "bin")];
}

function requiredFiles(layout: ToolchainLayout): string[] {
  return [
    layout.hydra,
    layout.bun,
    layout.softnet,
    resolved(layout.tart) ?? layout.tart,
    layout.cli,
    join(layout.containerRoot, "bin", "container"),
  ];
}

async function checkEntries(
  entries: ReadonlyMap<string, string>,
  walker: Walker,
): Promise<{ files: number; unreadable: string[] }> {
  let files = 0;
  const unreadable: string[] = [];
  for (const [path, expected] of entries) {
    walker.check(path);
    const stats = lstatOrUndefined(path);
    if (!stats?.isFile()) {
      walker.findings.push({ detail: "is missing or no longer a regular file", fix: RESTORE_HINT, path });
      continue;
    }
    const actual = await sha256(path).catch((error: NodeJS.ErrnoException) => error);
    if (actual instanceof Error) {
      if (actual.code === "EACCES") unreadable.push(path);
      else walker.findings.push({ detail: `cannot be read (${actual.message})`, fix: RESTORE_HINT, path });
      continue;
    }
    if (actual === expected) {
      files += 1;
      continue;
    }
    walker.findings.push({
      detail: `has SHA-256 ${actual}, but ${expected} was recorded at install`,
      fix: `Find out who changed it, then ${RESTORE_HINT.toLowerCase()}`,
      path,
    });
  }
  return { files, unreadable };
}

function softnetFindings(path: string, walker: Walker): void {
  const stats = lstatOrUndefined(path);
  if (!stats?.isFile()) return;
  const mode = stats.mode & PERMISSION_BITS;
  if (walker.owners.includes(stats.uid) && mode === SOFTNET_MODE) return;
  walker.findings.push({
    detail: `is owned by uid ${stats.uid} with mode ${mode.toString(OCTAL).padStart(4, "0")}; Tart needs it setuid root and runnable only by its group (4750)`,
    fix: "chown root:<the fleet's group> and chmod 4750 it, as the install script does",
    path,
  });
}

function pathDirectory(directory: string, walker: Walker): void {
  walker.check(directory);
  let names: string[];
  try {
    names = readdirSync(directory);
  } catch {
    return;
  }
  for (const name of names) walker.check(join(directory, name));
}

function pathWalker(owners: readonly number[]): Walker {
  const findings: ToolchainFinding[] = [];
  const checked = new Map<string, boolean>();

  const component = (path: string, via: string | undefined): boolean => {
    const known = checked.get(path);
    if (known !== undefined) return known;
    const stats = lstatOrUndefined(path);
    const problem = stats ? ownerProblem(stats, owners) : undefined;
    if (problem) findings.push({ detail: via ? `${problem} (reached from ${via})` : problem, fix: fixFor(path), path });
    checked.set(path, problem === undefined);
    return problem === undefined;
  };

  const check = (path: string): void => {
    const steps: string[] = [];
    const { end, links } = followPath(path, steps);
    const plain = new Set(chain(path));
    const via = steps.some((step) => !plain.has(step)) ? path : undefined;
    for (const step of steps) component(step, plain.has(step) ? undefined : via);
    if (end === "loop") findings.push({ detail: "leads through too many links", fix: "Remove the link", path });
    if (end === "missing" && links > 0)
      findings.push({ detail: "leads through a link to a missing file", fix: "Remove the link", path });
  };

  return { check, findings, owners };
}

type Followed = { end: "found" | "loop" | "missing"; links: number };

function followPath(path: string, steps: string[]): Followed {
  const pending = path.split("/").filter(Boolean);
  let current = "/";
  let links = 0;
  steps.push(current);
  while (pending.length > 0) {
    const name = pending.shift() as string;
    if (name === "." || name === "..") {
      current = name === ".." ? dirname(current) : current;
      continue;
    }
    const next = join(current, name);
    const stats = lstatOrUndefined(next);
    if (!stats) return { end: "missing", links };
    steps.push(next);
    if (!stats.isSymbolicLink()) {
      current = next;
      continue;
    }
    links += 1;
    if (links > MAX_LINKS) return { end: "loop", links };
    const target = linkTarget(next);
    if (target === undefined) return { end: "missing", links };
    current = isAbsolute(target) ? "/" : current;
    pending.unshift(...target.split("/").filter(Boolean));
  }
  return { end: "found", links };
}

function ownerProblem(stats: Stats, owners: readonly number[]): string | undefined {
  if (!owners.includes(stats.uid)) return `is owned by uid ${stats.uid}, not root`;
  if (stats.isSymbolicLink()) return undefined;
  return (stats.mode & GROUP_OR_OTHER_WRITABLE) === 0 ? undefined : "is writable by its group or by other users";
}

function fixFor(path: string): string {
  return `Make ${path} owned by root and writable only by root, or move it out of the path Hydra runs from`;
}

function chain(path: string): string[] {
  const parent = dirname(path);
  return parent === path ? [path] : [...chain(parent), path];
}

function resolved(path: string): string | undefined {
  try {
    return realpathSync(path);
  } catch {
    return undefined;
  }
}

function linkTarget(path: string): string | undefined {
  try {
    return readlinkSync(path);
  } catch {
    return undefined;
  }
}

function lstatOrUndefined(path: string): Stats | undefined {
  try {
    return lstatSync(path);
  } catch {
    return undefined;
  }
}

function readManifest(path: string): { entries: Map<string, string>; problems: ToolchainFinding[] } | undefined {
  let text: string;
  try {
    text = readFileSync(path, "utf-8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    return {
      entries: new Map(),
      problems: [{ detail: `cannot be read (${(error as Error).message})`, fix: RESTORE_HINT, path }],
    };
  }
  const entries = new Map<string, string>();
  const problems: ToolchainFinding[] = [];
  for (const [index, line] of text.split("\n").entries()) {
    if (line === "") continue;
    const match = MANIFEST_LINE.exec(line);
    if (match) entries.set(match[2] as string, match[1] as string);
    else problems.push({ detail: `line ${index + 1} is not a SHA-256 checksum line`, fix: RESTORE_HINT, path });
  }
  return { entries, problems };
}

async function sha256(path: string): Promise<string> {
  const hasher = new Bun.CryptoHasher("sha256");
  hasher.update(await Bun.file(path).bytes());
  return hasher.digest("hex");
}

function dedupe(findings: readonly ToolchainFinding[]): ToolchainFinding[] {
  const seen = new Set<string>();
  return findings.filter((finding) => {
    const key = `${finding.path}\u0000${finding.detail}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
