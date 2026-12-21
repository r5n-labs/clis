import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, type KeyObject, sign } from "node:crypto";

export type SkKind = "ed25519" | "ecdsa";
export type SkKey = { kind: SkKind; keyType: string; privateKey: KeyObject; publicBlob: Buffer; publicLine: string };
export type SkSignatureInput = {
  key: SkKey;
  namespace: string;
  message: string | Uint8Array;
  flags: number;
  counter?: number;
  application?: string;
  hashAlgorithm?: "sha256" | "sha512";
};

export const SK_SIGNATURE_MARKER = "ari-test-sk-signature-helper";
export const SK_ED25519 = "sk-ssh-ed25519@openssh.com";
export const SK_ECDSA = "sk-ecdsa-sha2-nistp256@openssh.com";
export const USER_PRESENT = 0x01;
export const USER_VERIFIED = 0x04;

const MAGIC = "SSHSIG";
const VERSION = 1;
const DEFAULT_APPLICATION = "ssh:";
const DEFAULT_COUNTER = 7;
const CURVE = "nistp256";
const UNCOMPRESSED_POINT = 0x04;
const COORDINATE_BYTES = 32;
const SIGN_BIT = 0x80;
const UINT32_BYTES = 4;
const ARMOUR_WIDTH = 70;
const ARMOUR_LINES = new RegExp(`.{1,${ARMOUR_WIDTH}}`, "g");
const BEGIN = "-----BEGIN SSH SIGNATURE-----";
const END = "-----END SSH SIGNATURE-----";

export function skKey(kind: SkKind): SkKey {
  const { privateKey } =
    kind === "ed25519" ? generateKeyPairSync("ed25519") : generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  return skKeyOf(privateKey);
}

export function skKeyFromPem(pem: string): SkKey {
  return skKeyOf(createPrivateKey(pem));
}

export function skKeyPem(key: SkKey): string {
  return key.privateKey.export({ format: "pem", type: "pkcs8" }).toString();
}

function skKeyOf(privateKey: KeyObject): SkKey {
  const publicKey = createPublicKey(privateKey.export({ format: "pem", type: "pkcs8" }));
  if (privateKey.asymmetricKeyType === "ed25519") {
    const raw = Buffer.from(publicKey.export({ format: "jwk" }).x ?? "", "base64url");
    const publicBlob = Buffer.concat([sshString(SK_ED25519), sshString(raw), sshString(DEFAULT_APPLICATION)]);
    return keyOf("ed25519", SK_ED25519, privateKey, publicBlob);
  }
  const { x = "", y = "" } = publicKey.export({ format: "jwk" });
  const point = Buffer.concat([
    Buffer.from([UNCOMPRESSED_POINT]),
    Buffer.from(x, "base64url"),
    Buffer.from(y, "base64url"),
  ]);
  const publicBlob = Buffer.concat([
    sshString(SK_ECDSA),
    sshString(CURVE),
    sshString(point),
    sshString(DEFAULT_APPLICATION),
  ]);
  return keyOf("ecdsa", SK_ECDSA, privateKey, publicBlob);
}

export function skSignature(input: SkSignatureInput): string {
  return armour(skSignatureBlob(input));
}

export function skSignatureBlob(input: SkSignatureInput): Buffer {
  const { key, namespace, flags } = input;
  const counter = input.counter ?? DEFAULT_COUNTER;
  const application = input.application ?? DEFAULT_APPLICATION;
  const hashAlgorithm = input.hashAlgorithm ?? "sha512";
  const signedData = Buffer.concat([
    Buffer.from(MAGIC),
    sshString(namespace),
    sshString(""),
    sshString(hashAlgorithm),
    sshString(digest(hashAlgorithm, input.message)),
  ]);
  const authenticated = Buffer.concat([
    digest("sha256", application),
    Buffer.from([flags]),
    uint32(counter),
    digest("sha256", signedData),
  ]);
  const signature = Buffer.concat([
    sshString(key.keyType),
    sshString(rawSignature(key, authenticated)),
    Buffer.from([flags]),
    uint32(counter),
  ]);
  return Buffer.concat([
    Buffer.from(MAGIC),
    uint32(VERSION),
    sshString(key.publicBlob),
    sshString(namespace),
    sshString(""),
    sshString(hashAlgorithm),
    sshString(signature),
  ]);
}

export function withFlags(armoured: string, flags: number): string {
  const blob = unarmour(armoured);
  const flagsOffset = blob.length - UINT32_BYTES - 1;
  const changed = Buffer.from(blob);
  changed[flagsOffset] = flags;
  return armour(changed);
}

export function armour(blob: Uint8Array): string {
  const body = Buffer.from(blob).toString("base64").match(ARMOUR_LINES) ?? [];
  return `${[BEGIN, ...body, END].join("\n")}\n`;
}

export function unarmour(armoured: string): Buffer {
  const lines = armoured.trim().split("\n");
  return Buffer.from(lines.slice(1, -1).join(""), "base64");
}

export function sshString(value: string | Uint8Array): Buffer {
  const bytes = typeof value === "string" ? Buffer.from(value) : Buffer.from(value);
  return Buffer.concat([uint32(bytes.length), bytes]);
}

export function uint32(value: number): Buffer {
  const bytes = Buffer.alloc(UINT32_BYTES);
  bytes.writeUInt32BE(value);
  return bytes;
}

function keyOf(kind: SkKind, keyType: string, privateKey: KeyObject, publicBlob: Buffer): SkKey {
  return {
    keyType,
    kind,
    privateKey,
    publicBlob,
    publicLine: `${keyType} ${publicBlob.toString("base64")} ${SK_SIGNATURE_MARKER}`,
  };
}

function rawSignature(key: SkKey, authenticated: Buffer): Buffer {
  if (key.kind === "ed25519") return sign(null, authenticated, key.privateKey);
  const pair = sign("sha256", authenticated, { dsaEncoding: "ieee-p1363", key: key.privateKey });
  return Buffer.concat([mpint(pair.subarray(0, COORDINATE_BYTES)), mpint(pair.subarray(COORDINATE_BYTES))]);
}

function mpint(value: Buffer): Buffer {
  const start = value.findIndex((byte) => byte !== 0);
  const trimmed = start === -1 ? Buffer.alloc(0) : value.subarray(start);
  const first = trimmed[0] ?? 0;
  return sshString((first & SIGN_BIT) === 0 ? trimmed : Buffer.concat([Buffer.from([0]), trimmed]));
}

function digest(algorithm: string, data: string | Uint8Array): Buffer {
  return createHash(algorithm).update(data).digest();
}
