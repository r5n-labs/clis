import { lstatSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import "./reference-network";

const ARGUS_SOURCE = "packages/argus/src";
const OCTAL_RADIX = 8;
const PERMISSION_BITS = 0o777;
const UUID = /[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/;
const [repository = "", asked = "", ...given] = process.argv.slice(2);
const root = process.cwd();

export type Query = () => Promise<string> | string;

export const checkout = repository;
export const query = asked;
export const inputs = given;
export const load = (path: string) => import(join(checkout, path));
export const loadSource = (path: string) => load(join(ARGUS_SOURCE, path));
export const loadPackage = (name: string) => import(Bun.resolveSync(name, join(checkout, "packages/argus")));
export const input = (index: number) => JSON.parse(inputs[index] ?? "null");
export const inputFile = (index: number) => JSON.parse(readFileSync(inputs[index] ?? "", "utf8"));
export const plain = (text: string) => text.replaceAll(realpathSync(root), "<dir>").replaceAll(root, "<dir>");

export function failure(error: unknown): string {
  const { _tag, hint, message } = error as { _tag?: string; hint?: string; message: string };
  return plain(JSON.stringify([_tag ?? "Error", message, hint ?? ""]));
}

export function outcome(run: () => unknown): string {
  try {
    return plain(JSON.stringify(run()) ?? "undefined");
  } catch (error) {
    return failure(error);
  }
}

export function eachCase<T>(cases: readonly T[], run: (value: T) => unknown): string {
  return cases.map((value) => outcome(() => run(value))).join("\n");
}

export function tree(directory: string): string {
  const lines: string[] = [];
  const visit = (path: string) => {
    for (const name of readdirSync(join(directory, path)).sort()) {
      const child = path ? `${path}/${name}` : name;
      const stat = lstatSync(join(directory, child));
      const mode = (stat.mode & PERMISSION_BITS).toString(OCTAL_RADIX);
      const directoryMark = stat.isDirectory() ? "/" : "";
      lines.push(`--- ${child.replace(UUID, "<uuid>")}${directoryMark} ${mode}`);
      if (stat.isDirectory()) visit(child);
      else lines.push(readFileSync(join(directory, child), "utf8"));
    }
  };
  visit("");
  return lines.join("\n");
}
