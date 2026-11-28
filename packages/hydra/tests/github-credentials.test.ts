import { afterEach, describe, expect, test } from "bun:test";
import { generateKeyPairSync, verify } from "node:crypto";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { APP_CREDENTIALS_HINT, appCredentials, GitHubCredentialsError } from "../src/github";
import { type FakeGitHub, fakeGitHub } from "./helpers/fake-github";

const APP_ID = 1234;
const INSTALLATION_ID = 5678;
const KEY_MODE = 0o600;
const GROUP_READABLE_MODE = 0o640;
const MAX_JWT_LIFETIME_SECONDS = 600;
const MS_PER_SECOND = 1_000;
const HOUR_MS = 3_600_000;
const FOUR_MINUTES_MS = 240_000;
const TOKEN_PATH = `/app/installations/${INSTALLATION_ID}/access_tokens`;
const roots: string[] = [];
const fakes: FakeGitHub[] = [];

function keyFile(mode = KEY_MODE) {
  const root = mkdtempSync(join(tmpdir(), "hydra-credentials-"));
  roots.push(root);
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const path = join(root, "app.pem");
  writeFileSync(path, privateKey.export({ format: "pem", type: "pkcs1" }));
  chmodSync(path, mode);
  return { path, publicKey };
}

function api(lifetimeMs: number, publicKey?: ReturnType<typeof keyFile>["publicKey"]) {
  let minted = 0;
  const fake = fakeGitHub((request, url) => {
    if (request.method !== "POST" || url.pathname !== TOKEN_PATH) return undefined;
    const jwt = request.headers.get("authorization")?.replace(/^Bearer /, "") ?? "";
    const [header = "", payload = "", signature = ""] = jwt.split(".");
    const valid =
      publicKey !== undefined &&
      verify("sha256", Buffer.from(`${header}.${payload}`), publicKey, Buffer.from(signature, "base64url"));
    if (!valid) return Response.json({ message: "A JSON web token could not be decoded" }, { status: 401 });
    minted++;
    return Response.json(
      { expires_at: new Date(Date.now() + lifetimeMs).toISOString(), token: `installation-token-${minted}` },
      { status: 201 },
    );
  });
  fakes.push(fake);
  return fake;
}

function claims(fake: FakeGitHub, index: number) {
  const jwt = fake.requests[index]?.authorization?.replace(/^Bearer /, "") ?? "";
  const [header = "", payload = ""] = jwt.split(".");
  return {
    header: JSON.parse(Buffer.from(header, "base64url").toString()),
    payload: JSON.parse(Buffer.from(payload, "base64url").toString()),
  };
}

afterEach(async () => {
  await Promise.all(fakes.splice(0).map((fake) => fake.stop()));
  for (const root of roots.splice(0)) rmSync(root, { force: true, recursive: true });
});

describe("GitHub App credentials", () => {
  test("mint an installation token with a signed RS256 JWT and reuse it while it is fresh", async () => {
    const key = keyFile();
    const fake = api(HOUR_MS, key.publicKey);
    const credentials = appCredentials(
      { appId: APP_ID, installationId: INSTALLATION_ID, mode: "app", privateKeyPath: key.path },
      fake.url,
    );
    const before = Math.floor(Date.now() / MS_PER_SECOND);

    expect(await credentials.token()).toBe("installation-token-1");
    expect(await credentials.token()).toBe("installation-token-1");

    expect(fake.requests).toHaveLength(1);
    const { header, payload } = claims(fake, 0);
    expect(header).toEqual({ alg: "RS256", typ: "JWT" });
    expect(payload.iss).toBe(APP_ID);
    expect(payload.iat).toBeLessThanOrEqual(before);
    expect(payload.exp).toBeGreaterThan(before);
    expect(payload.exp - payload.iat).toBeLessThanOrEqual(MAX_JWT_LIFETIME_SECONDS);
  });

  test("mint a new token once the cached one is within five minutes of expiry", async () => {
    const key = keyFile();
    const fake = api(FOUR_MINUTES_MS, key.publicKey);
    const credentials = appCredentials(
      { appId: APP_ID, installationId: INSTALLATION_ID, mode: "app", privateKeyPath: key.path },
      fake.url,
    );

    expect(await credentials.token()).toBe("installation-token-1");
    expect(await credentials.token()).toBe("installation-token-2");
  });

  test.each([
    { expected: "is open to its group or others (mode 0640)", mode: GROUP_READABLE_MODE, present: true },
    { expected: "(ENOENT)", mode: KEY_MODE, present: false },
  ])("refuse a key file that $expected before calling GitHub", async ({ expected, mode, present }) => {
    const key = keyFile(mode);
    if (!present) rmSync(key.path);
    const fake = api(HOUR_MS, key.publicKey);
    const credentials = appCredentials(
      { appId: APP_ID, installationId: INSTALLATION_ID, mode: "app", privateKeyPath: key.path },
      fake.url,
    );

    const error = await credentials.token().then(
      () => undefined,
      (cause: unknown) => cause,
    );

    expect(error).toBeInstanceOf(GitHubCredentialsError);
    expect((error as Error).message).toContain(key.path);
    expect((error as Error).message).toContain(expected);
    expect((error as Error).message).not.toContain("PRIVATE KEY");
    expect(fake.requests).toHaveLength(0);
  });

  test.each([
    { expected: "returned 404 (Not Found)", installationId: INSTALLATION_ID + 1, token: "installation-token" },
    { expected: "returned 201 (the response has an unexpected shape)", installationId: INSTALLATION_ID, token: "" },
  ])("report a failed mint as a credentials problem: $expected", async ({ expected, installationId, token }) => {
    const key = keyFile();
    const fake = fakeGitHub((request, url) =>
      request.method === "POST" && url.pathname === TOKEN_PATH
        ? Response.json({ expires_at: new Date(Date.now() + HOUR_MS).toISOString(), token }, { status: 201 })
        : undefined,
    );
    fakes.push(fake);
    const credentials = appCredentials(
      { appId: APP_ID, installationId, mode: "app", privateKeyPath: key.path },
      fake.url,
    );

    const error = await credentials.token().then(
      () => undefined,
      (cause: unknown) => cause,
    );

    expect(error).toBeInstanceOf(GitHubCredentialsError);
    expect((error as GitHubCredentialsError).message).toStartWith(
      `Mint an installation token for GitHub App ${APP_ID} failed: POST /app/installations/${installationId}/access_tokens`,
    );
    expect((error as GitHubCredentialsError).message).toContain(expected);
    expect((error as GitHubCredentialsError).hint).toBe(APP_CREDENTIALS_HINT);
  });
});
