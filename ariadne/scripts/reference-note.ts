import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { inputFile, loadSource, plain, type Query } from "./reference-kit";

type Failure = Error & { _tag?: string; cause?: unknown; hint?: string };

const [script = "", checkout = ""] = process.argv.slice(1);

async function shown(read: () => unknown): Promise<string> {
  try {
    return `ok ${JSON.stringify(await read())}`;
  } catch (error) {
    if (!(error instanceof Error)) throw error;
    const { _tag, cause, hint, message } = error as Failure;
    const causes = cause instanceof Error ? [cause.message] : [];
    return `refused ${_tag ?? "Error"} ${JSON.stringify(message)} | ${JSON.stringify(hint ?? "")} | ${JSON.stringify(causes)}`;
  }
}

function fromStdin(path: string): string {
  const words = [process.execPath, "--no-env-file", "--config=/dev/null", script, checkout, "note-stdin"];
  const ran = Bun.spawnSync(words, { stderr: "inherit", stdin: Bun.file(path) });
  if (ran.exitCode !== 0) throw new Error("The query for standard input failed");
  return ran.stdout.toString();
}

export const noteQueries: Record<string, Query> = {
  "note-files": async () => {
    const { readNoteFile } = await loadSource("services/note-input.ts");
    const lines: string[] = [];
    for (const path of JSON.parse(inputFile(0)) as string[]) {
      lines.push(await shown(() => readNoteFile(path.replace("<dir>", process.cwd()))));
    }
    return plain(lines.join("\n"));
  },
  "note-stdin": async () => {
    const { readNoteStdin } = await loadSource("services/note-input.ts");
    return shown(readNoteStdin);
  },
  "note-texts": async () => {
    const { readNoteFile } = await loadSource("services/note-input.ts");
    const [texts, piped] = JSON.parse(inputFile(0)) as [string[], number];
    const lines: string[] = [];
    mkdirSync("typescript");
    for (const [index, hex] of texts.entries()) {
      const path = join(process.cwd(), "typescript", `${index}`);
      writeFileSync(path, Buffer.from(hex, "hex"));
      lines.push(await shown(() => readNoteFile(path)));
      if (index < piped) lines.push(fromStdin(path));
    }
    return plain(lines.join("\n")).replaceAll("<dir>/typescript/", "<file>/");
  },
};
