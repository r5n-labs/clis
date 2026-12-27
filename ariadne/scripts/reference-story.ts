import fs from "node:fs";
import { dirname, join } from "node:path";
import { requireInside } from "./own-home";

export type Act = (words: string[]) => unknown;

const FIXTURE_DATE = "2026-01-05T10:00:00Z";
export const root = fs.realpathSync(process.cwd());
export const at = (path = ""): string => join(root, path);
const searchPath = process.env.PATH ?? "";
export const text = (words: string[]): string =>
  words.join(" ").replaceAll("\\n", "\n").replaceAll("<dir>", root).replaceAll("<path>", searchPath);

export function put(path: string, content: string): void {
  requireInside(root, path);
  fs.mkdirSync(dirname(at(path)), { recursive: true });
  fs.writeFileSync(at(path), content);
}

export function setVariable(name: string, value: string | undefined): void {
  const { [name]: _before, ...rest } = process.env;
  process.env = value === undefined ? rest : { ...rest, [name]: value };
}

export function shell(script: string): void {
  const dates = { GIT_AUTHOR_DATE: FIXTURE_DATE, GIT_COMMITTER_DATE: FIXTURE_DATE };
  const env = { ...process.env, ...dates } as Record<string, string>;
  const ran = Bun.spawnSync(["sh", "-euc", script, "sh"], { cwd: root, env, stderr: "inherit" });
  if (ran.exitCode !== 0) throw new Error(`The fixture failed: ${script}`);
}

export function replaced(path: string, words: string[]): void {
  const [from = "", to = ""] = text(words).split(" => ");
  const before = fs.readFileSync(at(path), "utf8");
  if (!before.includes(from)) throw new Error(`${path} does not hold ${from}`);
  fs.writeFileSync(
    at(path),
    before.replace(from, () => to),
  );
}
