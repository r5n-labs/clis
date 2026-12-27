import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fenceFiles } from "./fence";
import { requireInside } from "./own-home";
import { inputFile, loadSource, outcome, plain, type Query } from "./reference-kit";
import { withoutReasons } from "./reference-store";

type Setup = Record<string, string | boolean | null>;
type Found = { setup: Setup; reason: null } | { setup: null; reason: string };
type Asked = { signing: Found; config: string | null; signers: string | null; now: number };
type Row = { config: string | null; signers: string | null; file: string; key: string | null };

const CONFIG = ".ari/config.json";
const SIGNERS = ".ari/allowed_signers";

function atTime<T>(now: number, run: () => T): T {
  const real = Date.now;
  Date.now = () => now;
  try {
    return run();
  } finally {
    Date.now = real;
  }
}

function tagged(run: () => unknown): string {
  let tag = "";
  const line = outcome(() => {
    try {
      return run();
    } catch (error) {
      if (error instanceof Error && "_tag" in error) tag = ` [${error._tag}]`;
      throw error;
    }
  });
  return `${line}${tag}`;
}

export const installSigningQueries: Record<string, Query> = {
  "signing-edits": async () => {
    const { signingEdit, signingOffer, usableSigning } = await loadSource("services/install/signing.ts");
    const lines = (JSON.parse(inputFile(0)) as Asked[]).map(({ config, now, signers, signing }) =>
      atTime(now, () => {
        const usable = usableSigning(signing, signers);
        const offer = usable === null ? "none" : signingOffer(usable);
        return `${tagged(() => signingEdit(signing, config, signers))} ${offer}`;
      }),
    );
    return withoutReasons(lines.join("\n"));
  },
  "signing-rows": async () => {
    const { signingDescription, signingProblem } = await loadSource("services/install/signing.ts");
    const root = process.cwd();
    const requireUnfenced = fenceFiles(root);
    const place = (file: string, text: string | null): void => {
      const path = join(root, file);
      requireInside(root, path);
      rmSync(path, { force: true });
      mkdirSync(dirname(path), { recursive: true });
      if (text !== null) writeFileSync(path, text);
    };
    const lines = (JSON.parse(inputFile(0)) as Row[]).map((row) => {
      place(CONFIG, row.config);
      place(SIGNERS, row.signers);
      return `${tagged(() => signingProblem(root, row))} ${signingDescription(row)}`;
    });
    requireUnfenced();
    return withoutReasons(plain(lines.join("\n")));
  },
};
