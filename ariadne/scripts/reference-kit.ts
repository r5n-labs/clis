import { readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import "./reference-network";

const ARIADNE_SOURCE = "packages/ariadne/src";
const [repository = "", asked = "", ...given] = process.argv.slice(2);
const root = process.cwd();

export type Query = () => Promise<string> | string;

export const checkout = repository;
export const query = asked;
export const inputs = given;
export const sourceRoot = join(checkout, ARIADNE_SOURCE);
export const loadSource = (path: string) => import(join(sourceRoot, path));
export const input = (index: number) => JSON.parse(inputs[index] ?? "null");
export const inputFile = (index: number) => readFileSync(inputs[index] ?? "", "utf8");
export const plain = (text: string) => text.replaceAll(realpathSync(root), "<dir>").replaceAll(root, "<dir>");
export const inputLines = <T>(show: (item: T) => string) => (JSON.parse(inputFile(0)) as T[]).map(show).join("\n");

export function outcome(run: () => unknown): string {
  try {
    return `ok ${JSON.stringify(run())}`;
  } catch (error) {
    if (!(error instanceof Error)) throw error;
    const hint = "hint" in error ? ` | ${JSON.stringify(error.hint ?? "")}` : "";
    return `refused ${JSON.stringify(error.message)}${hint}`;
  }
}
