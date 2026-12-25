export type SkEvidence = { userPresent: boolean; userVerified: boolean; counter: number };
export type SshsigEvidence = { keyType: string; namespace: string; hashAlgorithm: string; sk: SkEvidence | null };
export type SshsigResult = { evidence: SshsigEvidence; error: null } | { evidence: null; error: string };

type ByteReader = {
  byte: () => number | null;
  uint32: () => number | null;
  bytes: () => Uint8Array | null;
  remaining: () => number;
};
type Fields<T> = { value: T; error: null } | { value: null; error: string };

export const SK_ED25519_KEY = "sk-ssh-ed25519@openssh.com";
export const SK_ECDSA_KEY = "sk-ecdsa-sha2-nistp256@openssh.com";
export const USER_PRESENT_FLAG = 0x01;
export const USER_VERIFIED_FLAG = 0x04;

const WEBAUTHN_ECDSA_SIGNATURE = "webauthn-sk-ecdsa-sha2-nistp256@openssh.com";
const SK_SIGNATURE_TYPES: Readonly<Record<string, readonly string[]>> = {
  [SK_ECDSA_KEY]: [SK_ECDSA_KEY, WEBAUTHN_ECDSA_SIGNATURE],
  [SK_ED25519_KEY]: [SK_ED25519_KEY],
};
const SK_PREFIX = "sk-";
const WEBAUTHN_PREFIX = "webauthn-sk-";
const BEGIN = "-----BEGIN SSH SIGNATURE-----";
const END = "-----END SSH SIGNATURE-----";
const MAGIC = "SSHSIG";
const VERSION = 1;
const UINT32_BYTES = 4;
const BYTE_SHIFT = 8;
const BASE64_BODY = /^[A-Za-z0-9+/]*={0,2}$/;
const BASE64_BLOCK = 4;
const LINE_BREAK = /\r?\n/;
const decoder = new TextDecoder("utf-8", { fatal: true });

export function sshsigEvidence(armoured: string): SshsigResult {
  const blob = unarmoured(armoured);
  if (blob.error !== null) return failed(blob.error);
  const reader = byteReader(blob.value);
  const magic = take(fixed(reader, MAGIC.length), "the magic preamble");
  if (magic.error !== null) return failed(magic.error);
  if (text(magic.value) !== MAGIC) return failed(`the blob does not start with ${MAGIC}`);
  const version = reader.uint32();
  if (version === null) return failed(truncated("the version"));
  if (version !== VERSION) return failed(`the signature version is ${version}, not ${VERSION}`);
  const outer = outerFields(reader);
  if (outer.error !== null) return failed(outer.error);
  if (reader.remaining() !== 0) return failed("the blob has bytes after the signature");
  const { hashAlgorithm, keyType, namespace, signature } = outer.value;
  const sk = skEvidence(keyType, signature);
  if (sk.error !== null) return failed(sk.error);
  return { error: null, evidence: { hashAlgorithm, keyType, namespace, sk: sk.value } };
}

function unarmoured(armoured: string): Fields<Uint8Array> {
  const lines = armoured
    .trim()
    .split(LINE_BREAK)
    .map((line) => line.trim());
  if (lines[0] !== BEGIN) return { error: `the signature does not start with ${BEGIN}`, value: null };
  if (lines.length < 2 || lines.at(-1) !== END) return { error: `the signature does not end with ${END}`, value: null };
  const body = lines.slice(1, -1).join("");
  if (body.length === 0 || body.length % BASE64_BLOCK !== 0 || !BASE64_BODY.test(body)) {
    return { error: "the signature body is not base64", value: null };
  }
  return { error: null, value: new Uint8Array(Buffer.from(body, "base64")) };
}

function outerFields(
  reader: ByteReader,
): Fields<{ keyType: string; namespace: string; hashAlgorithm: string; signature: Uint8Array }> {
  const publicKey = take(reader.bytes(), "the public key");
  if (publicKey.error !== null) return publicKey;
  const keyType = textField(byteReader(publicKey.value).bytes(), "the public key's type");
  if (keyType.error !== null) return keyType;
  const namespace = textField(reader.bytes(), "the namespace");
  if (namespace.error !== null) return namespace;
  const reserved = take(reader.bytes(), "the reserved field");
  if (reserved.error !== null) return reserved;
  const hashAlgorithm = textField(reader.bytes(), "the hash algorithm");
  if (hashAlgorithm.error !== null) return hashAlgorithm;
  const signature = take(reader.bytes(), "the signature");
  if (signature.error !== null) return signature;
  const value = {
    hashAlgorithm: hashAlgorithm.value,
    keyType: keyType.value,
    namespace: namespace.value,
    signature: signature.value,
  };
  return { error: null, value };
}

function skEvidence(keyType: string, signature: Uint8Array): Fields<SkEvidence | null> {
  const reader = byteReader(signature);
  const signatureType = textField(reader.bytes(), "the signature's type");
  if (signatureType.error !== null) return signatureType;
  const allowed = SK_SIGNATURE_TYPES[keyType];
  if (allowed === undefined) {
    return isSkType(signatureType.value) || keyType.startsWith(SK_PREFIX)
      ? { error: `a ${keyType} key cannot make a ${signatureType.value} signature`, value: null }
      : { error: null, value: null };
  }
  if (!allowed.includes(signatureType.value)) {
    return { error: `a ${keyType} key cannot make a ${signatureType.value} signature`, value: null };
  }
  const bytes = take(reader.bytes(), "the signature bytes");
  if (bytes.error !== null) return bytes;
  const flags = reader.byte();
  if (flags === null) return { error: truncated("the flags"), value: null };
  const counter = reader.uint32();
  if (counter === null) return { error: truncated("the counter"), value: null };
  const webauthn = signatureType.value.startsWith(WEBAUTHN_PREFIX);
  if (!webauthn && reader.remaining() !== 0) return { error: "the signature has bytes after its counter", value: null };
  const userPresent = (flags & USER_PRESENT_FLAG) !== 0;
  const userVerified = (flags & USER_VERIFIED_FLAG) !== 0;
  return { error: null, value: { counter, userPresent, userVerified } };
}

function isSkType(type: string): boolean {
  return type.startsWith(SK_PREFIX) || type.startsWith(WEBAUTHN_PREFIX);
}

function byteReader(data: Uint8Array): ByteReader {
  let offset = 0;
  const uint32 = (): number | null => {
    if (offset + UINT32_BYTES > data.length) return null;
    let value = 0;
    for (let index = 0; index < UINT32_BYTES; index += 1) {
      value = value * (1 << BYTE_SHIFT) + (data[offset + index] ?? 0);
    }
    offset += UINT32_BYTES;
    return value;
  };
  return {
    byte: () => {
      const value = data[offset];
      if (value === undefined) return null;
      offset += 1;
      return value;
    },
    bytes: () => {
      const length = uint32();
      if (length === null || offset + length > data.length) return null;
      const value = data.subarray(offset, offset + length);
      offset += length;
      return value;
    },
    remaining: () => data.length - offset,
    uint32,
  };
}

function fixed(reader: ByteReader, length: number): Uint8Array | null {
  const bytes: number[] = [];
  for (let index = 0; index < length; index += 1) {
    const value = reader.byte();
    if (value === null) return null;
    bytes.push(value);
  }
  return new Uint8Array(bytes);
}

function take(value: Uint8Array | null, field: string): Fields<Uint8Array> {
  return value === null ? { error: truncated(field), value: null } : { error: null, value };
}

function textField(value: Uint8Array | null, field: string): Fields<string> {
  if (value === null) return { error: truncated(field), value: null };
  const decoded = text(value);
  return decoded === null ? { error: `${field} is not UTF-8 text`, value: null } : { error: null, value: decoded };
}

function text(value: Uint8Array): string | null {
  try {
    return decoder.decode(value);
  } catch {
    return null;
  }
}

function truncated(field: string): string {
  return `the signature ends inside ${field}`;
}

function failed(error: string): SshsigResult {
  return { error, evidence: null };
}
