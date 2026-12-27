import fs from "node:fs";
import { dirname, join } from "node:path";
import { inputFile, inputLines, loadSource, plain, type Query } from "./reference-kit";
import { answered, filesUnder, TEMPORARY_NAME, withoutReasons } from "./reference-store";

type Step = [name: string, file: string, ...args: never[]];
type Act = (file: string, ...args: never[]) => unknown;

const PERMISSIONS = 0o777;
const OCTAL = 8;
const FILES = "files";
const NO_JSON = /^refused "(JSON Parse error|Unexpected end of JSON).*$/;
const SPACES = / +/g;

const refusal = (error: unknown): string => {
  if (!(error instanceof Error)) throw error;
  return "refused";
};

const withoutHalves = (value: unknown): unknown =>
  JSON.parse(JSON.stringify(value, (_, part) => (typeof part === "string" ? part.toWellFormed() : part)));

const attempt = (run: () => void): void => {
  try {
    run();
  } catch (error) {
    if (!(error instanceof Error && "code" in error)) throw error;
  }
};

async function acts(root: string): Promise<Record<string, Act>> {
  const settings = await loadSource("services/hooks/settings-file.ts");
  const { canonicalPath } = await loadSource("services/hooks/projects.ts");
  const { timestampedFiles } = await loadSource("services/ledger-files.ts");
  const place = (file: string): string => join(root, file);
  return {
    canonical: (file) => canonicalPath(place(file)),
    ledger: (file) => timestampedFiles(place(file)).sort(),
    link: (file, target: string) => attempt(() => fs.symlinkSync(target.replace("<root>", root), place(file))),
    makeDirectory: (file) => attempt(() => fs.mkdirSync(place(file), { recursive: true })),
    mode: (file) => (fs.statSync(place(file)).mode & PERMISSIONS).toString(OCTAL),
    put: (file, text: string, mode: number) => {
      attempt(() => fs.mkdirSync(dirname(place(file)), { recursive: true }));
      attempt(() => {
        fs.writeFileSync(place(file), text);
        fs.chmodSync(place(file), mode);
      });
    },
    read: (file) => settings.readJsonObject(root, file),
    state: (file) => settings.readState(place(file), (value: unknown) => ({ value: withoutHalves(value) }), "fallback"),
    text: (file) => settings.settingsText(root, file),
    through: (file, text: string) => settings.writeAtomically(place(file), text),
    write: (file, value: object) => settings.writeJsonObject(root, file, value),
    writeText: (file, text: string) => settings.writeSettings(root, file, text),
  };
}

export const settingsQueries: Record<string, Query> = {
  "json-edits": async () => {
    const { editJson } = await loadSource("services/hooks/json-edit.ts");
    return inputLines(([text, value]: [string, string]) => {
      try {
        return `ok ${JSON.stringify(editJson(text, JSON.parse(value)))}`;
      } catch (error) {
        return refusal(error);
      }
    });
  },
  "plain-json": async () => {
    const { withoutComments } = await loadSource("services/hooks/json-edit.ts");
    return inputLines((text: string) => JSON.stringify(`${withoutComments(text)} `.replace(SPACES, " ")));
  },
  settings: async () => {
    const root = process.cwd();
    const known = await acts(root);
    const lines: string[] = [];
    for (const [name, file, ...args] of JSON.parse(inputFile(0)) as Step[]) {
      const act = known[name];
      if (!act) throw new Error(`No step ${name}`);
      const line = withoutReasons(await answered(() => act(file, ...args)));
      lines.push(`${name} ${file} ${JSON.stringify(args)}`, line.replace(NO_JSON, "refused <no JSON>"));
    }
    return plain([...lines, ...filesUnder(root, FILES)].join("\n")).replaceAll(TEMPORARY_NAME, "/<temporary>");
  },
};
