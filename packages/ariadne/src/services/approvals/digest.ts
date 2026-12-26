import { stableStringify } from "../../domain/json";

export const CODE_LENGTH = 8;
export const CODE_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

const BITS_PER_CHARACTER = 5;
const BITS_PER_BYTE = 8;
const CHARACTER_MASK = 0b11111;

export function itemCode(view: unknown): string {
  const digest = new Bun.CryptoHasher("sha256").update(stableStringify(view)).digest();
  let code = "";
  let buffer = 0;
  let bits = 0;
  for (const byte of digest) {
    buffer = (buffer << BITS_PER_BYTE) | byte;
    bits += BITS_PER_BYTE;
    while (bits >= BITS_PER_CHARACTER && code.length < CODE_LENGTH) {
      bits -= BITS_PER_CHARACTER;
      code += CODE_ALPHABET[(buffer >> bits) & CHARACTER_MASK] ?? "";
    }
    if (code.length === CODE_LENGTH) return code;
    buffer &= (1 << bits) - 1;
  }
  return code;
}
