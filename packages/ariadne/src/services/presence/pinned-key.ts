import type { DecisionSigner } from "../decisions/recording";
import { presenceMissing } from "./types";

const ARMOUR_LINE = "-----";
const KEY_OFFSET = 10;
const LENGTH_BYTES = 4;

export function pinnedSigner(signer: DecisionSigner, pinned: string | null, kept?: string): DecisionSigner {
  if (pinned === null) return signer;
  return {
    sign: async (decision) => {
      const signed = await signer.sign(decision);
      if (signingKeyOf(signed.entry.signature) === pinned) return signed;
      throw presenceMissing("another key than the one that was set up made it", kept);
    },
    summary: signer.summary,
  };
}

export function signingKeyOf(armoured: string): string {
  const body = armoured
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => !line.startsWith(ARMOUR_LINE))
    .join("");
  const key = lengthPrefixed(Buffer.from(body, "base64"), KEY_OFFSET);
  return `${lengthPrefixed(key, 0).toString("utf8")} ${key.toString("base64")}`;
}

function lengthPrefixed(bytes: Buffer, offset: number): Buffer {
  const start = offset + LENGTH_BYTES;
  return bytes.subarray(start, start + bytes.readUInt32BE(offset));
}
