import { Exit } from "@r5n/cli-core";
import { array, boolean, enums, nullable, number, string, unknown } from "banditypes";
import { fileGlobProblem, globProblem, writtenGlobProblem } from "./glob";

export class ValidationError extends Error {
  readonly _tag = "ValidationError";
}

export type UnknownRecord = Record<string, unknown>;

const NAME_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const IDENTIFIER_PATTERN = /^[A-Za-z_$][A-Za-z0-9_$]*$/;
const NAME_EXPECTATION = "must be lower-case letters and digits separated by single hyphens";
const PROTOTYPE_KEYS = new Set(Object.getOwnPropertyNames(Object.prototype));

const stringSchema = string();
const booleanSchema = boolean();
const numberSchema = number();
const listSchema = array(unknown());
const nullableStringSchema = string().or(nullable());

export function withValidation<T>(subject: string, hint: string, parse: () => T): T {
  try {
    return parse();
  } catch (error) {
    if (error instanceof ValidationError) throw new Exit(`Invalid ${subject}: ${error.message}`, hint);
    throw error;
  }
}

export function childPath(parent: string, key: string | number): string {
  if (typeof key === "number") return `${parent}[${key}]`;
  if (!IDENTIFIER_PATTERN.test(key)) return `${parent}[${JSON.stringify(key)}]`;
  return parent.length === 0 ? key : `${parent}.${key}`;
}

export function readObject(value: unknown, path: string, keys: readonly string[]): UnknownRecord {
  const record = requireRecord(value, path);
  const unexpected = Object.keys(record).find((key) => !keys.includes(key));
  if (unexpected !== undefined) {
    throw new ValidationError(`${path} has unknown key ${JSON.stringify(unexpected)}; expected ${keys.join(", ")}`);
  }
  return record;
}

export function readMap<T>(
  value: unknown,
  path: string,
  read: (item: unknown, itemPath: string, key: string) => T,
): [string, T][] {
  return Object.entries(requireRecord(value, path)).map(([key, item]) => {
    if (PROTOTYPE_KEYS.has(key)) throw new ValidationError(`${childPath(path, key)} uses a reserved name`);
    return [key, read(item, childPath(path, key), key)];
  });
}

export function readOptional<T>(value: unknown, fallback: T, read: (value: unknown) => T): T {
  return value === undefined ? fallback : read(value);
}

export function readOptionalYaml<T>(value: unknown, fallback: T, read: (value: unknown) => T): T {
  return value === undefined || value === null ? fallback : read(value);
}

export function readRequired<T>(value: unknown, path: string, read: (value: unknown, path: string) => T): T {
  if (value === undefined || value === null) throw new ValidationError(`${path} is required`);
  return read(value, path);
}

export function readString(value: unknown, path: string): string {
  return cast(stringSchema, value, path, "must be a string");
}

export function readNonEmptyString(value: unknown, path: string): string {
  const text = readString(value, path);
  if (text.trim().length === 0) throw new ValidationError(`${path} must not be empty`);
  return text;
}

export function readNullableString(value: unknown, path: string): string | null {
  return cast(nullableStringSchema, value, path, "must be a string or null");
}

export function readName(value: unknown, path: string): string {
  const name = readString(value, path);
  if (!NAME_PATTERN.test(name)) throw new ValidationError(`${path} ${NAME_EXPECTATION}, got ${JSON.stringify(name)}`);
  return name;
}

export function readBoolean(value: unknown, path: string): boolean {
  return cast(booleanSchema, value, path, "must be true or false");
}

export function readPositiveInteger(value: unknown, path: string): number {
  const parsed = cast(numberSchema, value, path, "must be a positive integer");
  if (!Number.isInteger(parsed) || parsed <= 0) throw new ValidationError(`${path} must be a positive integer`);
  return parsed;
}

export function readNonNegativeInteger(value: unknown, path: string): number {
  const parsed = cast(numberSchema, value, path, "must be a non-negative integer");
  if (!Number.isInteger(parsed) || parsed < 0) throw new ValidationError(`${path} must be a non-negative integer`);
  return parsed;
}

export function readPositiveNumber(value: unknown, path: string): number {
  const parsed = cast(numberSchema, value, path, "must be a positive number");
  if (!Number.isFinite(parsed) || parsed <= 0) throw new ValidationError(`${path} must be a positive number`);
  return parsed;
}

export function readRatio(value: unknown, path: string): number {
  const parsed = cast(numberSchema, value, path, "must be a number greater than 0 and at most 1");
  if (!(parsed > 0 && parsed <= 1)) throw new ValidationError(`${path} must be a number greater than 0 and at most 1`);
  return parsed;
}

export function readEnum<const T extends string>(values: readonly T[], value: unknown, path: string): T {
  return cast(enums(values), value, path, `must be one of ${values.join(", ")}`);
}

export function readList<T>(value: unknown, path: string, read: (item: unknown, itemPath: string) => T): T[] {
  const items = cast(listSchema, value, path, "must be a list");
  return items.map((item, index) => read(item, childPath(path, index)));
}

export function readStringList(value: unknown, path: string): string[] {
  return readList(value, path, readString);
}

export function readGlobList(value: unknown, path: string): string[] {
  return readList(value, path, (item, itemPath) => readGlob(item, itemPath, globProblem));
}

export function readWrittenGlobList(value: unknown, path: string): string[] {
  return readList(value, path, (item, itemPath) => readGlob(item, itemPath, writtenGlobProblem));
}

export function readFileGlobList(value: unknown, path: string): string[] {
  return readList(value, path, (item, itemPath) => readGlob(item, itemPath, fileGlobProblem));
}

function readGlob(value: unknown, path: string, problemOf: (glob: string) => string | null): string {
  const glob = readString(value, path);
  const problem = problemOf(glob);
  if (problem !== null) throw new ValidationError(`${path} ${problem}`);
  return glob;
}

export function requireRecord(value: unknown, path: string): UnknownRecord {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new ValidationError(`${path} must be an object`);
  }
  return value as UnknownRecord;
}

function cast<T>(schema: (value: unknown) => T, value: unknown, path: string, expectation: string): T {
  try {
    return schema(value);
  } catch {
    throw new ValidationError(`${path} ${expectation}`);
  }
}
