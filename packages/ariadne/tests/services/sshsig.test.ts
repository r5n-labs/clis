import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runProcess } from "@r5n/cli-core/testing";
import { type SshsigResult, sshsigEvidence } from "../../src/services/decisions/sshsig";
import {
  armour,
  SK_ECDSA,
  SK_ED25519,
  SK_SIGNATURE_MARKER,
  type SkKey,
  type SkKind,
  skKey,
  skSignature,
  skSignatureBlob,
  sshString,
  uint32,
  unarmour,
  withFlags,
} from "../helpers/sk-signature";

const NAMESPACE = "ari-presence";
const PRINCIPAL = "person@example.test";
const MESSAGE = "ari presence challenge\n";
const KINDS: readonly SkKind[] = ["ed25519", "ecdsa"];
const KEY_TYPES: Record<SkKind, string> = { ecdsa: SK_ECDSA, ed25519: SK_ED25519 };
const FLAG_CASES = [
  { flags: 0x00, userPresent: false, userVerified: false },
  { flags: 0x01, userPresent: true, userVerified: false },
  { flags: 0x05, userPresent: true, userVerified: true },
] as const;
const COUNTER = 4242;
const SUCCESS = 0;
const SOURCE = join(import.meta.dir, "..", "..", "src", "services", "decisions", "sshsig.ts");
const CLI_SOURCE = join(import.meta.dir, "..", "..", "src", "cli.ts");
const HELPER = join(import.meta.dir, "..", "helpers", "sk-signature.ts");
const BUILD_TIMEOUT_MS = 60_000;
const PROCESS_OR_FILE = [/node:child_process/, /node:fs/, /Bun\.spawn/, /Bun\.file/, /runCommand/, /\bimport\b/];

let directory = "";

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), "ari-sshsig-"));
});

afterEach(() => {
  rmSync(directory, { force: true, recursive: true });
});

function evidenceOf(result: SshsigResult) {
  if (result.error !== null) throw new Error(`expected evidence, got: ${result.error}`);
  return result.evidence;
}

function errorOf(result: SshsigResult): string {
  if (result.error === null) throw new Error("expected an error value");
  return result.error;
}

function signed(key: SkKey, flags: number): string {
  return skSignature({ counter: COUNTER, flags, key, message: MESSAGE, namespace: NAMESPACE });
}

async function sshKeygen(argv: readonly string[], stdin = ""): Promise<{ exitCode: number; output: string }> {
  const result = await runProcess(["ssh-keygen", ...argv], { cwd: directory, stdin });
  return { exitCode: result.exitCode, output: `${result.stdout}${result.stderr}` };
}

async function verified(publicLine: string, signature: string): Promise<{ exitCode: number; output: string }> {
  const signers = join(directory, "allowed_signers");
  const file = join(directory, "message.sig");
  writeFileSync(signers, `${PRINCIPAL} namespaces="${NAMESPACE}" ${publicLine}\n`);
  writeFileSync(file, signature);
  return sshKeygen(["-Y", "verify", "-f", signers, "-I", PRINCIPAL, "-n", NAMESPACE, "-s", file], MESSAGE);
}

async function ed25519Signature(): Promise<string> {
  const key = join(directory, "plain");
  const message = join(directory, "plain-message");
  writeFileSync(message, MESSAGE);
  expect((await sshKeygen(["-t", "ed25519", "-N", "", "-q", "-C", "plain", "-f", key])).exitCode).toBe(SUCCESS);
  expect((await sshKeygen(["-Y", "sign", "-n", NAMESPACE, "-f", key, message])).exitCode).toBe(SUCCESS);
  return readFileSync(`${message}.sig`, "utf8");
}

function outerBlob(fields: { magic?: string; version?: number; keyBlob: Buffer; signature: Buffer }): Buffer {
  return Buffer.concat([
    Buffer.from(fields.magic ?? "SSHSIG"),
    uint32(fields.version ?? 1),
    sshString(fields.keyBlob),
    sshString(NAMESPACE),
    sshString(""),
    sshString("sha512"),
    sshString(fields.signature),
  ]);
}

describe("sshsigEvidence on sk signatures", () => {
  for (const kind of KINDS) {
    for (const { flags, userPresent, userVerified } of FLAG_CASES) {
      test(`reads the flags 0x0${flags} and the counter of a ${kind} sk signature`, () => {
        const evidence = evidenceOf(sshsigEvidence(signed(skKey(kind), flags)));
        expect(evidence).toEqual({
          hashAlgorithm: "sha512",
          keyType: KEY_TYPES[kind],
          namespace: NAMESPACE,
          sk: { counter: COUNTER, userPresent, userVerified },
        });
      });
    }
  }

  test("reads a sha256 signature and accepts CR LF line ends", () => {
    const armoured = skSignature({
      flags: 1,
      hashAlgorithm: "sha256",
      key: skKey("ed25519"),
      message: MESSAGE,
      namespace: "x",
    });
    const evidence = evidenceOf(sshsigEvidence(armoured.replaceAll("\n", "\r\n")));
    expect(evidence.hashAlgorithm).toBe("sha256");
    expect(evidence.namespace).toBe("x");
  });

  test("reports sk null for an ed25519 signature made by the real ssh-keygen", async () => {
    const evidence = evidenceOf(sshsigEvidence(await ed25519Signature()));
    expect(evidence).toEqual({ hashAlgorithm: "sha512", keyType: "ssh-ed25519", namespace: NAMESPACE, sk: null });
  });
});

describe("sshsigEvidence on malformed input", () => {
  test("refuses missing or wrong armour and a body that is not base64", () => {
    const armoured = signed(skKey("ed25519"), 1);
    const lines = armoured.trim().split("\n");
    expect(errorOf(sshsigEvidence(""))).toContain("does not start with -----BEGIN SSH SIGNATURE-----");
    expect(errorOf(sshsigEvidence(lines.slice(1).join("\n")))).toContain("does not start with");
    expect(errorOf(sshsigEvidence(lines.slice(0, -1).join("\n")))).toContain("does not end with");
    expect(
      errorOf(
        sshsigEvidence(lines.join("\n").replace("-----BEGIN SSH SIGNATURE-----", "-----BEGIN SSH SIGNATURE----- x")),
      ),
    ).toContain("does not start with");
    const broken = [lines[0], `${lines[1]?.slice(0, -1)}!`, ...lines.slice(2)].join("\n");
    expect(errorOf(sshsigEvidence(broken))).toBe("the signature body is not base64");
    expect(errorOf(sshsigEvidence(`${lines[0]}\n${lines.at(-1)}`))).toBe("the signature body is not base64");
  });

  test("refuses a wrong magic, another version, a mismatched signature type and trailing bytes", () => {
    const key = skKey("ed25519");
    const inner = unarmour(signed(key, 1));
    const signature = Buffer.concat([sshString(SK_ED25519), sshString(Buffer.alloc(64)), Buffer.from([1]), uint32(1)]);
    expect(errorOf(sshsigEvidence(armour(outerBlob({ keyBlob: key.publicBlob, magic: "SSHSIH", signature }))))).toBe(
      "the blob does not start with SSHSIG",
    );
    expect(errorOf(sshsigEvidence(armour(outerBlob({ keyBlob: key.publicBlob, signature, version: 2 }))))).toBe(
      "the signature version is 2, not 1",
    );
    const plainType = Buffer.concat([sshString("ssh-ed25519"), sshString(Buffer.alloc(64))]);
    expect(errorOf(sshsigEvidence(armour(outerBlob({ keyBlob: key.publicBlob, signature: plainType }))))).toBe(
      `a ${SK_ED25519} key cannot make a ssh-ed25519 signature`,
    );
    const plainKey = Buffer.concat([sshString("ssh-ed25519"), sshString(Buffer.alloc(32))]);
    expect(errorOf(sshsigEvidence(armour(outerBlob({ keyBlob: plainKey, signature }))))).toBe(
      `a ssh-ed25519 key cannot make a ${SK_ED25519} signature`,
    );
    expect(errorOf(sshsigEvidence(armour(Buffer.concat([inner, Buffer.from([0])]))))).toBe(
      "the blob has bytes after the signature",
    );
    const longer = Buffer.concat([signature, Buffer.from([0])]);
    expect(errorOf(sshsigEvidence(armour(outerBlob({ keyBlob: key.publicBlob, signature: longer }))))).toBe(
      "the signature has bytes after its counter",
    );
  });

  test("refuses a type or namespace that is not UTF-8", () => {
    const key = skKey("ed25519");
    const signature = Buffer.concat([sshString(Buffer.from([0xff, 0xfe])), sshString(Buffer.alloc(64))]);
    expect(errorOf(sshsigEvidence(armour(outerBlob({ keyBlob: key.publicBlob, signature }))))).toBe(
      "the signature's type is not UTF-8 text",
    );
  });

  for (const kind of KINDS) {
    test(`returns an error value, never an exception, at every truncation point of a ${kind} sk blob`, () => {
      const blob = skSignatureBlob({ flags: 1, key: skKey(kind), message: MESSAGE, namespace: NAMESPACE });
      for (let length = 0; length < blob.length; length += 1) {
        const result = sshsigEvidence(armour(blob.subarray(0, length)));
        expect(result.evidence).toBeNull();
        expect(result.error ?? "").toMatch(/^(the signature ends inside |the signature body is not base64$)/);
      }
      expect(evidenceOf(sshsigEvidence(armour(blob))).sk?.userPresent).toBe(true);
    });
  }
});

describe("the real ssh-keygen and the test signatures", () => {
  for (const kind of KINDS) {
    test(`accepts ${kind} sk signatures whatever the flags, so ari must read the user-presence flag`, async () => {
      const key = skKey(kind);
      for (const { flags } of FLAG_CASES) {
        const result = await verified(key.publicLine, signed(key, flags));
        expect(result.output).toContain(`Good "${NAMESPACE}" signature for ${PRINCIPAL}`);
        expect(result.exitCode).toBe(SUCCESS);
      }
    });

    test(`refuses a ${kind} sk signature whose flags byte changed after signing`, async () => {
      const key = skKey(kind);
      const changed = withFlags(signed(key, 0x00), 0x01);
      expect(evidenceOf(sshsigEvidence(changed)).sk?.userPresent).toBe(true);
      const result = await verified(key.publicLine, changed);
      expect(result.exitCode).not.toBe(SUCCESS);
      expect(result.output).toContain("Could not verify signature");
    });
  }
});

describe("what the parser can reach", () => {
  test("starts no process, reads no file and imports nothing", () => {
    const source = readFileSync(SOURCE, "utf8");
    for (const pattern of PROCESS_OR_FILE) expect(source).not.toMatch(pattern);
  });

  test(
    "no bundle of the CLI carries the test signature helper",
    async () => {
      const cli = await Bun.build({ entrypoints: [CLI_SOURCE], target: "bun" });
      const helper = await Bun.build({ entrypoints: [HELPER], target: "bun" });
      expect(cli.success).toBe(true);
      expect(helper.success).toBe(true);
      expect(await helper.outputs[0]?.text()).toContain(SK_SIGNATURE_MARKER);
      expect(await cli.outputs[0]?.text()).not.toContain(SK_SIGNATURE_MARKER);
    },
    BUILD_TIMEOUT_MS,
  );
});
