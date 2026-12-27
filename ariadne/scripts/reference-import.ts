import { join } from "node:path";
import { requireOwnHome } from "./own-home";
import type { Act } from "./reference-guard";
import { loadSource, type Query } from "./reference-kit";
import { type Named, stepsQuery } from "./reference-memory";
import { snapshotActs } from "./reference-snapshots";

type Asked = { env?: Record<string, string>; from?: string; in?: string; main?: string };
type Scanned = { name: string; bytes: number; sha256: string | null; skipped: string | null; privacy: unknown[] };

const STATE = ".git/ari";
const PLACES = [".ari/knowledge", "docs", `${STATE}/local`, `${STATE}/locks`, `${STATE}/sleep`];
export const HOME_REFUSAL = "The home of this step lies outside the fixture";

export function ownEnvironment(given: Record<string, string> = {}): NodeJS.ProcessEnv {
  const environment: NodeJS.ProcessEnv = { ...process.env, ...given };
  try {
    requireOwnHome(process.cwd(), environment);
  } catch (error) {
    throw new Error(HOME_REFUSAL, { cause: error });
  }
  return environment;
}

export async function importActs(root: string): Promise<Record<string, Act>> {
  ownEnvironment();
  const apply = await loadSource("services/memory-import/apply.ts");
  const { importCandidates, importContext, pendingImport } = await loadSource("services/memory-import/candidates.ts");
  const { readImportLedger } = await loadSource("services/memory-import/ledger.ts");
  const { parseImportEntry } = await loadSource("services/memory-import/ledger-schema.ts");
  const { importHint, importHintLines } = await loadSource("services/memory-import/status.ts");
  const undo = await loadSource("services/memory-import/undo.ts");
  const { locateClaudeMemory } = await loadSource("services/claude-memory/locate.ts");
  const { scanMemoryDirectory } = await loadSource("services/claude-memory/scan.ts");
  const doctor = await loadSource("services/doctor/auto-memory.ts");
  const treeOf = (asked: Asked) => (asked.in === undefined ? root : join(root, asked.in));
  const contextOf = async (asked: Asked) => {
    const context = await importContext(treeOf(asked), ownEnvironment(asked.env), treeOf(asked));
    return asked.main === undefined ? context : { ...context, mainCheckout: asked.main };
  };
  const decision = (context: { root: string; mainCheckout: string; environment: NodeJS.ProcessEnv }) =>
    doctor.autoMemoryDecisionAt(context.root, context.mainCheckout, context.environment);
  return {
    ...(await snapshotActs(root)),
    applyImport: async (asked, file) => apply.applyImport(await contextOf(asked), join(root, file), asked),
    autoMemory: async (asked) => {
      const found = decision(await contextOf(asked));
      return { ...found, decides: doctor.installDecides(found) };
    },
    checkAutoMemory: (asked: Asked) => doctor.checkAutoMemory(treeOf(asked), ownEnvironment(asked.env)),
    importCandidates: async (asked: Asked) => importCandidates(await contextOf(asked), asked.from),
    importHintLines: (pending) => importHintLines(pending),
    locateMemory: async (asked: Asked) => locateClaudeMemory({ ...(await contextOf(asked)), from: asked.from }),
    parseImportEntry: (value, file, hint) => parseImportEntry(value, file, hint),
    pendingCapped: async (asked) => {
      const context = await contextOf(asked);
      return importHint({ ...context, capped: true }, () => decision(context).off);
    },
    pendingImport: (asked: Asked) => pendingImport(treeOf(asked), ownEnvironment(asked.env)),
    previewImport: async (asked, file) => apply.previewImport(await contextOf(asked), join(root, file), asked),
    previewImportUndo: async (asked, id) => undo.previewImportUndo(await contextOf(asked), id ?? undefined),
    readImportLedger: () => readImportLedger(join(root, STATE, "local")),
    scanMemory: (path) => scanMemoryDirectory(join(root, path)),
    scanSizes: (path) =>
      scanMemoryDirectory(join(root, path)).map(
        (file: Scanned) =>
          `${file.name} ${file.bytes} ${file.sha256 ?? "-"} ${file.skipped ?? "-"} ${file.privacy.length}`,
      ),
    undoImport: async (asked, id) => undo.undoImport(await contextOf(asked), id ?? undefined),
  };
}

export const importNames: Named = (root) => [
  ["<project>", root.replace(/[^A-Za-z0-9]/g, "-")],
  ["<home>", process.cwd()],
];

export const importQueries: Record<string, Query> = {
  import: stepsQuery({ acts: importActs, named: importNames, places: PLACES, sorted: true }),
};
