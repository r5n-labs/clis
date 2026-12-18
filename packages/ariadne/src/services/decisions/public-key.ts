export type PublicKey = { keyType: string; key: string };

const KEY_TYPE =
  /^(?:ssh-[a-z0-9-]+|ecdsa-sha2-[a-z0-9-]+|sk-[a-z0-9-]+@openssh\.com|[a-z0-9-]+-cert-v01@openssh\.com)$/;
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;
const WORDS = /\s+/;
const PADDING = /=+$/;
const FINGERPRINT_PREFIX = "SHA256:";

export function parsePublicKey(text: string): PublicKey | null {
  const [keyType, key] = text.trim().split(WORDS);
  if (keyType === undefined || key === undefined) return null;
  return KEY_TYPE.test(keyType) && BASE64.test(key) ? { key, keyType } : null;
}

export function keyFingerprint(publicKey: string): string {
  const key = parsePublicKey(publicKey)?.key ?? "";
  const digest = new Bun.CryptoHasher("sha256").update(Buffer.from(key, "base64")).digest("base64");
  return `${FINGERPRINT_PREFIX}${digest.replace(PADDING, "")}`;
}
