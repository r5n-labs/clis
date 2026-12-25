import { existsSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import { absoluteProgram } from "../absolute-path";
import { gitConfigEntry } from "../repo";
import { keyFingerprint, parsePublicKey } from "./public-key";

export type SigningSetup = {
  program: string;
  programScope: string | null;
  principal: string;
  keyFile: string;
  keyScope: string;
  literal: boolean;
  publicKey: string;
  keyType: string;
  fingerprint: string;
};
export type SetupResult = { setup: SigningSetup; reason: null } | { setup: null; reason: string };

type SigningKey = { keyFile: string; literal: boolean; publicKey: string } | { reason: string };

const SSH_FORMAT = "ssh";
const LITERAL_PREFIX = "key::";
const PUBLIC_SUFFIX = ".pub";
const HOME_PREFIX = "~/";
const DEFAULT_PROGRAM = "ssh-keygen";
const TRUSTED_SCOPES: ReadonlySet<string> = new Set(["global", "system"]);

export async function signingSetup(root: string): Promise<SetupResult> {
  const format = await gitConfigEntry(root, "gpg.format");
  if (format?.value.trim() !== SSH_FORMAT) return refused("gpg.format is not ssh");
  const signingKeyEntry = await gitConfigEntry(root, "user.signingkey");
  const configured = signingKeyEntry?.value.trim() ?? "";
  if (signingKeyEntry === null || configured.length === 0) return refused("user.signingkey is not set");
  const principal = (await gitConfigEntry(root, "user.email"))?.value.trim() ?? "";
  if (principal.length === 0) return refused("user.email is not set");
  const chosen = await gitConfigEntry(root, "gpg.ssh.program");
  if (chosen !== null && !isTrustedScope(chosen.scope)) {
    return refused(
      `gpg.ssh.program is set in the ${chosen.scope} git config; set it only in your global or system git config`,
    );
  }
  const named = chosen?.value.trim() ?? "";
  const name = named || DEFAULT_PROGRAM;
  const programScope = named.length === 0 ? null : (chosen?.scope ?? null);
  const program = absoluteProgram(expandedHome(name));
  if (program === null) return refused(`the signing program ${name} is not on an absolute PATH entry`);
  const key = signingKey(root, configured);
  if ("reason" in key) return refused(key.reason);
  const parsed = parsePublicKey(key.publicKey.trim());
  if (parsed === null) return refused("user.signingkey does not lead to an SSH public key");
  const publicKey = `${parsed.keyType} ${parsed.key}`;
  const fingerprint = keyFingerprint(publicKey);
  const keyScope = signingKeyEntry.scope;
  const setup = { ...key, fingerprint, keyScope, keyType: parsed.keyType, principal, program, programScope, publicKey };
  return { reason: null, setup };
}

export function isTrustedScope(scope: string | null): boolean {
  return scope !== null && TRUSTED_SCOPES.has(scope);
}

function signingKey(root: string, configured: string): SigningKey {
  if (configured.startsWith(LITERAL_PREFIX)) {
    return { keyFile: configured, literal: true, publicKey: configured.slice(LITERAL_PREFIX.length).trim() };
  }
  const expanded = expandedHome(configured);
  const path = isAbsolute(expanded) ? expanded : resolve(root, expanded);
  if (!isFile(path)) return { reason: `the key file ${path} does not exist` };
  const publicPath = path.endsWith(PUBLIC_SUFFIX) ? path : `${path}${PUBLIC_SUFFIX}`;
  if (!isFile(publicPath)) {
    return { reason: `the public key ${publicPath} does not exist; ari shows its fingerprint before it signs` };
  }
  return { keyFile: path, literal: false, publicKey: readFileSync(publicPath, "utf8") };
}

function expandedHome(path: string): string {
  return path.startsWith(HOME_PREFIX) ? join(homedir(), path.slice(HOME_PREFIX.length)) : path;
}

function isFile(path: string): boolean {
  return existsSync(path) && statSync(path).isFile();
}

function refused(reason: string): SetupResult {
  return { reason, setup: null };
}
