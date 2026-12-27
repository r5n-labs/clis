import { inputFile, loadSource, type Query } from "./reference-kit";

type Asked = { flags: Record<string, unknown>; json: boolean; operands: string[] };

const NO_FLAGS = {
  all: false,
  archive: false,
  browse: false,
  dryRun: false,
  force: false,
  ifDue: false,
  import: false,
  notes: false,
  restore: false,
  search: false,
  sleep: false,
  snapshot: false,
  snapshots: false,
  unarchive: false,
  undo: false,
};

export function refusal(error: unknown): string {
  if (!(error instanceof Error)) throw error;
  const { exitCode, hint, _tag } = error as Error & { _tag?: string; exitCode?: number; hint?: string };
  return `exit ${exitCode ?? "none"} ${_tag ?? error.name} ${JSON.stringify(error.message)} | ${JSON.stringify(hint ?? "")}`;
}

export const memoryCommandQueries: Record<string, Query> = {
  "memory-requests": async () => {
    const { memoryRequest } = await loadSource("commands/memory/memory-modes.ts");
    const { stableStringify } = await loadSource("domain/json.ts");
    const line = ({ flags, json, operands }: Asked): string => {
      try {
        const request = memoryRequest({ ...NO_FLAGS, ...flags }, operands, { json });
        return `ok ${JSON.stringify(JSON.parse(stableStringify(JSON.parse(JSON.stringify(request)))))}`;
      } catch (error) {
        return refusal(error);
      }
    };
    return (JSON.parse(inputFile(0)) as Asked[]).map(line).join("\n");
  },
};
