import { readFile, writeFile } from "node:fs/promises";
import { Exit, errorMessage, updateJson } from "@r5n/cli-core";
import { VERSION_FILE_PATTERN_FLAGS } from "../constants";
import { DEPENDENCY_KINDS, type ReleaseUnit, type ReleaseUnitMember } from "../domain";
import type { ReleaseUnitVersionFile } from "../types";

export const UNIT_VERSION_MISMATCH_TAG = "ReleaseUnitVersionMismatch";

const MATCH_FLAGS = `dg${VERSION_FILE_PATTERN_FLAGS}`;
const VERSION_GROUP = 1;
const MISSING = "missing";
const PROBLEM_SEPARATOR = "; ";

type Manifest = Record<string, unknown>;

type MemberDocument = { content: string; manifest: Manifest; member: ReleaseUnitMember };

type VersionFileDocument = { content: string; file: ReleaseUnitVersionFile; matches: RegExpExecArray[] };

type UnitDocuments = { members: MemberDocument[]; versionFiles: VersionFileDocument[] };

export async function findUnitVersionProblems(unit: ReleaseUnit, version: string): Promise<string[]> {
  return describeProblems(unit, await readUnitDocuments(unit), version);
}

export async function assertUnitLockstep(unit: ReleaseUnit, version: string): Promise<void> {
  assertDocumentsInLockstep(unit, await readUnitDocuments(unit), version);
}

export async function writeUnitVersion(
  unit: ReleaseUnit,
  from: string,
  to: string,
  originals: Map<string, string>,
): Promise<void> {
  const documents = await readUnitDocuments(unit);
  assertDocumentsInLockstep(unit, documents, from);

  const memberNames = new Set(unit.members.map((member) => member.name));
  const before = new Map<string, string>();
  const after = new Map<string, string>();
  const current = (path: string, content: string): string => after.get(path) ?? content;
  const record = (path: string, content: string, next: string): void => {
    if (!before.has(path)) before.set(path, content);
    after.set(path, next);
  };

  for (const { content, member } of documents.members) {
    const manifest = parseManifest(unit, member.file, current(member.file, content));
    record(member.file, content, updateJson(current(member.file, content), bumpManifest(manifest, memberNames, to)));
  }
  for (const { content, file } of documents.versionFiles) {
    record(file.path, content, replaceVersion(unit, file, current(file.path, content), to));
  }

  for (const [path, next] of after) {
    const original = before.get(path);
    if (original !== undefined && !originals.has(path)) originals.set(path, original);
    await writeFile(path, next, "utf-8");
  }
}

function assertDocumentsInLockstep(unit: ReleaseUnit, documents: UnitDocuments, version: string): void {
  const problems = describeProblems(unit, documents, version);
  if (problems.length === 0) return;
  throw new Exit(
    `Release unit ${unit.id} is not in lockstep at ${version}: ${formatUnitVersionProblems(problems)}`,
    `Set every member, pin between members and version file of ${unit.id} to ${version}, then release again`,
    1,
    { tag: UNIT_VERSION_MISMATCH_TAG },
  );
}

export function formatUnitVersionProblems(problems: readonly string[]): string {
  return problems.join(PROBLEM_SEPARATOR);
}

function describeProblems(unit: ReleaseUnit, documents: UnitDocuments, version: string): string[] {
  const memberNames = unit.members.map((member) => member.name);
  const problems: string[] = [];

  for (const { manifest, member } of documents.members) {
    if (manifest.version !== version) problems.push(`${member.file} version is ${describe(manifest.version)}`);
    for (const kind of DEPENDENCY_KINDS) {
      const dependencies = asRecord(manifest[kind]);
      for (const name of memberNames) {
        if (!dependencies || !Object.hasOwn(dependencies, name) || dependencies[name] === version) continue;
        problems.push(`${member.file} ${kind}.${name} is ${describe(dependencies[name])}`);
      }
    }
  }

  for (const { file, matches } of documents.versionFiles) {
    const [match] = matches;
    if (!match || matches.length > 1) {
      problems.push(`${file.path} matches its version pattern ${matches.length} times`);
      continue;
    }
    if (match[VERSION_GROUP] !== version) problems.push(`${file.path} version is ${describe(match[VERSION_GROUP])}`);
  }

  return problems;
}

async function readUnitDocuments(unit: ReleaseUnit): Promise<UnitDocuments> {
  const members: MemberDocument[] = [];
  for (const member of unit.members) {
    const content = await readUnitFile(unit, member.file);
    members.push({ content, manifest: parseManifest(unit, member.file, content), member });
  }

  const versionFiles: VersionFileDocument[] = [];
  for (const file of unit.versionFiles) {
    const content = await readUnitFile(unit, file.path);
    versionFiles.push({ content, file, matches: matchVersion(file, content) });
  }

  return { members, versionFiles };
}

async function readUnitFile(unit: ReleaseUnit, path: string): Promise<string> {
  try {
    return await readFile(path, "utf-8");
  } catch (error) {
    throw new Exit(
      `Release unit ${unit.id} cannot read ${path}: ${errorMessage(error)}`,
      `Restore ${path} or fix units.${unit.id} in .sisyphus/config.json`,
      1,
      { cause: error },
    );
  }
}

function parseManifest(unit: ReleaseUnit, path: string, content: string): Manifest {
  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch (error) {
    throw new Exit(`Release unit ${unit.id} cannot parse ${path}: ${errorMessage(error)}`, undefined, 1, {
      cause: error,
    });
  }
  const manifest = asRecord(parsed);
  if (!manifest) throw new Exit(`Release unit ${unit.id} manifest ${path} is not a JSON object`);
  return manifest;
}

function bumpManifest(manifest: Manifest, memberNames: ReadonlySet<string>, version: string): Manifest {
  const next: Manifest = { ...manifest, version };
  for (const kind of DEPENDENCY_KINDS) {
    const dependencies = asRecord(manifest[kind]);
    if (!dependencies) continue;
    next[kind] = Object.fromEntries(
      Object.entries(dependencies).map(([name, specifier]) => [name, memberNames.has(name) ? version : specifier]),
    );
  }
  return next;
}

function matchVersion(file: ReleaseUnitVersionFile, content: string): RegExpExecArray[] {
  return [...content.matchAll(new RegExp(file.pattern, MATCH_FLAGS))];
}

function replaceVersion(unit: ReleaseUnit, file: ReleaseUnitVersionFile, content: string, version: string): string {
  const matches = matchVersion(file, content);
  const range = matches.length === 1 ? matches[0]?.indices?.[VERSION_GROUP] : undefined;
  if (!range) {
    throw new Exit(
      `Release unit ${unit.id} cannot write ${version} into ${file.path}: its version pattern matches ${matches.length} times after the other changes to that file`,
      `Give every location in units.${unit.id}.versionFiles its own unambiguous pattern`,
      1,
      { tag: UNIT_VERSION_MISMATCH_TAG },
    );
  }
  const [start, end] = range;
  return `${content.slice(0, start)}${version}${content.slice(end)}`;
}

function describe(value: unknown): string {
  return typeof value === "string" ? value : MISSING;
}

function asRecord(value: unknown): Manifest | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Manifest) : undefined;
}
