import { createPrivateKey, type KeyObject, sign } from "node:crypto";
import { constants, type Stats } from "node:fs";
import { open, stat } from "node:fs/promises";
import { type ConfigManager, Exit } from "@r5n/cli-core";
import { fail, object, string } from "banditypes";
import type { AppCredentialsConfig, CredentialsConfig, HydraConfig } from "../types";
import {
  createGitHubClient,
  GitHubApiError,
  type GitHubClient,
  lazyGitHubClient,
  resolveApiUrl,
  type TokenSource,
} from "./client";

export type CredentialsKind = CredentialsConfig["mode"];

export type GitHubCredentials = TokenSource & { kind: CredentialsKind };

export type GitHubConnection = { client: GitHubClient; credentials: GitHubCredentials };

type CachedToken = { expiresAt: number; token: string };

const GH_HOSTNAME = "github.com";
const JWT_BACKDATE_SECONDS = 60;
const JWT_LIFETIME_SECONDS = 540;
const REFRESH_MARGIN_MS = 5 * 60 * 1_000;
const MS_PER_SECOND = 1_000;
const PRIVATE_MODE_BITS = 0o077;
const MODE_BITS = 0o777;
const OCTAL_RADIX = 8;
const MODE_DIGITS = 4;
const KEY_OPEN_FLAGS = constants.O_RDONLY | constants.O_NONBLOCK;

export const APP_CREDENTIALS_HINT = "Check the GitHub App's id, installation id and private key in credentials";

export const tokenSchema = string().map((value) => (value.trim() === "" ? fail() : value));

const installationTokenSchema = object({ expires_at: string(), token: tokenSchema });
const connections = new WeakMap<ConfigManager<HydraConfig>, GitHubConnection>();

export class GitHubCredentialsError extends Exit {
  readonly _tag = "GitHubCredentialsError";
}

export function connectGitHub(
  settings: CredentialsConfig | undefined,
  env: Record<string, string | undefined>,
): GitHubConnection {
  let connection: GitHubConnection | undefined;
  const connect = (): GitHubConnection => {
    if (connection) return connection;
    const apiUrl = resolveApiUrl(env);
    const credentials = settings?.mode === "app" ? appCredentials(settings, apiUrl) : ghCredentials();
    connection = { client: createGitHubClient({ apiUrl, auth: credentials }), credentials };
    return connection;
  };

  return {
    client: lazyGitHubClient(() => connect().client),
    credentials: {
      kind: settings?.mode ?? "gh",
      async token() {
        return connect().credentials.token();
      },
    },
  };
}

export function githubConnection(config: ConfigManager<HydraConfig>): GitHubConnection {
  const existing = connections.get(config);
  if (existing) return existing;
  const connection = connectGitHub(config.get("credentials"), process.env);
  connections.set(config, connection);
  return connection;
}

export function describeCredentials(settings: CredentialsConfig | undefined): string {
  return settings?.mode === "app"
    ? `GitHub App ${settings.appId}, installation ${settings.installationId}, key ${settings.privateKeyPath}`
    : "the gh login (gh auth token)";
}

export async function privateKeyProblem(path: string): Promise<string | undefined> {
  try {
    return keyFileProblem(await stat(path));
  } catch (error) {
    return `cannot be read (${(error as NodeJS.ErrnoException).code ?? "unknown error"})`;
  }
}

export function ghCredentials(): GitHubCredentials {
  let pending: Promise<string> | undefined;

  return {
    kind: "gh",
    token() {
      pending ??= readGhToken().catch((error: unknown) => {
        pending = undefined;
        throw error;
      });
      return pending;
    },
  };
}

export function appCredentials(settings: AppCredentialsConfig, apiUrl: string): GitHubCredentials {
  const minting = createGitHubClient({
    apiUrl,
    auth: { token: async () => signAppJwt(settings.appId, await readPrivateKey(settings.privateKeyPath)) },
  });
  let cached: CachedToken | undefined;
  let pending: Promise<CachedToken> | undefined;

  async function mint(): Promise<CachedToken> {
    try {
      const { expires_at, token } = await minting.request({
        idempotent: true,
        method: "POST",
        operation: `Mint an installation token for GitHub App ${settings.appId}`,
        path: `/app/installations/${settings.installationId}/access_tokens`,
        schema: installationTokenSchema,
      });
      return { expiresAt: Date.parse(expires_at), token };
    } catch (error) {
      throw error instanceof GitHubApiError ? new GitHubCredentialsError(error.message, APP_CREDENTIALS_HINT) : error;
    }
  }

  return {
    kind: "app",
    async token() {
      if (cached && cached.expiresAt - REFRESH_MARGIN_MS > Date.now()) return cached.token;
      pending ??= mint().finally(() => {
        pending = undefined;
      });
      const minted = await pending;
      cached = Number.isFinite(minted.expiresAt) ? minted : undefined;
      return minted.token;
    },
  };
}

async function readGhToken(): Promise<string> {
  const result = await Bun.$`gh auth token --hostname ${GH_HOSTNAME}`.quiet().nothrow();
  const token = result.stdout.toString().trim();
  if (result.exitCode === 0 && token) return token;

  const stderr = result.stderr.toString().trim();
  throw new GitHubCredentialsError(
    `gh auth token failed for ${GH_HOSTNAME}${stderr ? `: ${stderr}` : ""}`,
    "Run gh auth login, or configure a GitHub App in credentials",
  );
}

async function readPrivateKey(path: string): Promise<KeyObject> {
  const hint = "credentials.privateKeyPath must name a PEM file owned by the user running Hydra, with mode 0600";
  let handle: Awaited<ReturnType<typeof open>>;
  try {
    handle = await open(path, KEY_OPEN_FLAGS);
  } catch (error) {
    throw new GitHubCredentialsError(
      `Cannot open the GitHub App private key ${path} (${(error as NodeJS.ErrnoException).code ?? "unknown error"})`,
      hint,
    );
  }

  try {
    const problem = keyFileProblem(await handle.stat());
    if (problem) throw new GitHubCredentialsError(`The GitHub App private key ${path} ${problem}`, hint);
    let key: KeyObject;
    try {
      key = createPrivateKey(await handle.readFile("utf8"));
    } catch {
      throw new GitHubCredentialsError(`The GitHub App private key ${path} is not a PEM private key`, hint);
    }
    if (key.asymmetricKeyType !== "rsa") {
      throw new GitHubCredentialsError(`The GitHub App private key ${path} is not an RSA key`, hint);
    }
    return key;
  } finally {
    await handle.close();
  }
}

function keyFileProblem(stats: Stats): string | undefined {
  const uid = process.getuid?.();
  if (!stats.isFile()) return "is not a regular file";
  if (uid === undefined) return "cannot be checked for its owner on this platform";
  if (stats.uid !== uid) return `is owned by uid ${stats.uid}, not by the user running Hydra (uid ${uid})`;
  if ((stats.mode & PRIVATE_MODE_BITS) !== 0) {
    return `is open to its group or others (mode ${(stats.mode & MODE_BITS).toString(OCTAL_RADIX).padStart(MODE_DIGITS, "0")})`;
  }
  return undefined;
}

function signAppJwt(appId: number, key: KeyObject): string {
  const issuedAt = Math.floor(Date.now() / MS_PER_SECOND) - JWT_BACKDATE_SECONDS;
  const header = base64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const payload = base64url(JSON.stringify({ exp: issuedAt + JWT_LIFETIME_SECONDS, iat: issuedAt, iss: appId }));
  const signature = sign("sha256", Buffer.from(`${header}.${payload}`), key).toString("base64url");
  return `${header}.${payload}.${signature}`;
}

function base64url(text: string): string {
  return Buffer.from(text).toString("base64url");
}
