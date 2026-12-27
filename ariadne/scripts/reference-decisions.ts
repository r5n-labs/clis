import { inputLines, loadSource, type Query } from "./reference-kit";

type Listing = { key: string; now: number; principal: string; text: string };

const LINE_BREAK = /\r?\n/;

const sshsig = () => loadSource("services/decisions/sshsig.ts");
const publicKey = () => loadSource("services/decisions/public-key.ts");
const allowedSigners = () => loadSource("services/decisions/allowed-signers.ts");

function orThrown(run: () => string): string {
  try {
    return run();
  } catch (error) {
    if (!(error instanceof Error)) throw error;
    return `thrown ${error.name}`;
  }
}

export const decisionQueries: Record<string, Query> = {
  "signature-texts": async () => {
    const { sshsigEvidence } = await sshsig();
    return inputLines((text: string) =>
      orThrown(() => {
        const { error, evidence } = sshsigEvidence(text);
        return error === null ? `ok ${JSON.stringify(evidence)}` : `refused ${JSON.stringify(error)}`;
      }),
    );
  },
  "signer-changes": async () => {
    const { signerChanges } = await allowedSigners();
    return inputLines(([before, after]: [string | null, string | null]) =>
      JSON.stringify(signerChanges(before, after)),
    );
  },
  "signer-keys": async () => {
    const { keyFingerprint, parsePublicKey } = await publicKey();
    return inputLines((text: string) => JSON.stringify([parsePublicKey(text), keyFingerprint(text)]));
  },
  "signer-lists": async () => {
    const { keyListing, listsPrincipal, parseSignerLine, unreadableLine, windowText } = await allowedSigners();
    return inputLines(({ key, now, principal, text }: Listing) => {
      const listing = keyListing(text, principal, key, now);
      const window = listing.listed || listing.window === null ? null : windowText(listing.window);
      const lines = text.split(LINE_BREAK).map(parseSignerLine);
      return JSON.stringify([listing, window, unreadableLine(text), listsPrincipal(text, principal), lines]);
    });
  },
};
