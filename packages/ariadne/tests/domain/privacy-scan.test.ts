import { describe, expect, test } from "bun:test";
import { type PrivacyFlagName, type PrivacyMode, redactPrivate, scanPrivacy } from "../../src/domain/privacy";

type Expected = { import: string[]; commit: string[] };

const MODES: readonly PrivacyMode[] = ["import", "commit"];
const part = (...pieces: string[]): string => pieces.join("");
const SECRET_VALUE = part("Sup3r", "Secret", "Value");
const HEX = part("9f86d081884c7d659a2feaa0c55ad015", "a3bf4f1b2b0b822cd15d6c15b0f00a08");
const GITHUB_TOKEN = part("gh", "p_", "A".repeat(36));
const ZERO_WIDTH_SPACE = "\u200b";
const TOKEN_TAIL = "x".repeat(24);
const SECRET_TAIL = "v".repeat(10);
const SECRET_KEYWORDS = ["token", "secret", "password", "passwd", "api_key", "apikey"];
const TOKEN_PREFIXES = [
  "ghp_",
  "gho_",
  "ghu_",
  "ghs_",
  "ghr_",
  "github_pat_",
  "glpat-",
  "xoxb-",
  "xoxp-",
  "npm_",
  "sk-",
];
const HOST_SUFFIXES = ["internal", "local", "lan", "localdomain", "home.arpa", "corp", "intranet", part("ts", ".net")];
const KEY_LINE_CHARS = 64;
const KEY_BODY = Array.from({ length: 4 }, (_, line) =>
  Buffer.from(`fake-key-material-line-${line}-`.repeat(3)).toString("base64").slice(0, KEY_LINE_CHARS),
);
const keyLine = (marker: string, label: string): string => `-----${marker} ${label} ${["PRIVATE", "KEY"].join(" ")}`;
const OPENSSH_KEY = [`${keyLine("BEGIN", "OPENSSH")}-----`, ...KEY_BODY, `${keyLine("END", "OPENSSH")}-----`].join(
  "\n",
);
const PGP_KEY = [
  `${keyLine("BEGIN", "PGP")} BLOCK-----`,
  "Version: fixture",
  "",
  ...KEY_BODY,
  "=Ab12",
  `${keyLine("END", "PGP")} BLOCK-----`,
].join("\n");

const KEY_END = `${keyLine("END", "RSA")}-----`;
const CUT_AT = 24;
const prefixedBody = (prefixes: readonly string[]): string[] =>
  KEY_BODY.slice(1).map((line, index) => `${prefixes[index] ?? ""}${line}`);
const CUT_TAILS: readonly (readonly [string, string, string])[] = [
  [
    "indented",
    ["FAILED", ...prefixedBody(["    ", "    ", "    "]).map((line) => `${line}  `), `    ${KEY_END}`, "exit 1"].join(
      "\n",
    ),
    "FAILED\n    <redacted token>\nexit 1",
  ],
  [
    "log-prefixed",
    [...prefixedBody(["web-1  | ", "web-12 | ", "web-1  | "]), `web-1  | ${KEY_END}`].join("\n"),
    "web-1  | <redacted token>",
  ],
  [
    "timestamped",
    [
      ...prefixedBody(["2026-12-16T10:00:01.125Z ", "2026-12-16T10:00:01.5Z ", "2026-12-16T10:00:02Z "]),
      `2026-12-16T10:00:02Z ${KEY_END}`,
    ].join("\n"),
    "2026-12-16T10:00:02Z <redacted token>",
  ],
  [
    "JSON-escaped",
    `${KEY_BODY.slice(1).join("\\n")}\\n${KEY_END}\\n", "client_id": "1"}`,
    '<redacted token>\\n", "client_id": "1"}',
  ],
  [
    "space-joined",
    `PRIVATE_KEY="${(KEY_BODY[0] ?? "").slice(CUT_AT)} ${KEY_BODY.slice(1).join(" ")} ${KEY_END}"`,
    'PRIVATE_KEY="<redacted token>"',
  ],
];

const GLUES = ["", " ", "/", ":", "(", ")", "@", "="];
const both = (...flags: string[]): Expected => ({ commit: flags, import: flags });

const REVIEW_SAMPLES: readonly (readonly [string, string, Expected])[] = [
  ["awsSecret", part("AWS_SECRET_ACCESS_KEY=", "wJalrXUtnFEMI", "K7MDENG", "bPxRfiCY", "EXAMPLEKEY"), both("token")],
  ["jsonPassword", `{"password": "${SECRET_VALUE}!"}`, both("token")],
  ["yamlQuoted", `db_password: "${SECRET_VALUE}"`, both("token")],
  ["passwordIs", `The staging password is ${SECRET_VALUE}`, both("token")],
  ["stripe", part("sk", "_live_", "51H", "x".repeat(38), "XYZ"), both("token")],
  ["googleKey", part("AI", "za", "SyD-", "EXAMPLE".repeat(4), "123"), both("token")],
  ["slackApp", part("xa", "pp-1-A0EXAMPLE-1234567890-", "abcdef".repeat(5)), both("token")],
  [
    "slackWebhook",
    part("https://hooks.", "slack.com/services/", "T00000000/B00000000/", "X".repeat(24)),
    both("token"),
  ],
  ["pgUrl", `postgres://admin:${SECRET_VALUE}@db.example.com:5432/app`, both("token")],
  ["basicAuthUrl", `https://deploy:${SECRET_VALUE}@registry.example.com/`, both("token")],
  ["npmrc", part("//registry.npmjs.org/:_auth", "Token=", "abcdef0123456789".repeat(2)), both("token")],
  ["macHomeNoTrailing", "cd /Users/alice", both("home-path")],
  ["phone", "Call Alice on +44 7700 900123 for access", both("phone")],
  ["ipv4", "10.0.0.5", both("ip-address")],
  ["bearerShort", "Authorization: Bearer abc123", both("token")],
  ["hexSecret", `secret_key_base ${HEX}`, both("token")],
];
const KEPT_ON_PURPOSE: readonly (readonly [string, string])[] = [
  ["privateHostNoSuffix", "ssh into build-07.prod.acme.io to rotate keys"],
  ["tilde", "Keys live in ~/.ssh/id_ed25519_work"],
  ["linuxRoot", "/root/.aws/credentials holds the deploy profile"],
  ["bareHex", HEX],
];
const POSITIVE: readonly (readonly [PrivacyFlagName, string])[] = [
  ["email", "Write to someone@example.org about it."],
  ["ip-address", "The box answers on 10.20.30.40 today."],
  ["ip-address", "Its address is fd00:1234::abcd:1 now."],
  ...HOST_SUFFIXES.map((suffix) => ["internal-host", `The service runs on box-1.${suffix} for now.`] as const),
  ...TOKEN_PREFIXES.map((prefix) => ["token", `It used ${prefix}${TOKEN_TAIL} once.`] as const),
  ["token", `The key id was ${"AKIA"}${"Q".repeat(16)} then.`],
  ["token", ["-----BEGIN", "PRIVATE", "KEY-----"].join(" ")],
  ["token", `A session held eyJ${"a".repeat(12)}.${"b".repeat(12)}.${"c".repeat(12)} once.`],
  ["token", `Send Bearer ${TOKEN_TAIL} along.`],
  ...SECRET_KEYWORDS.flatMap((keyword) => [
    ["token", `${keyword}=${SECRET_TAIL}`] as const,
    ["token", `${keyword}: ${SECRET_TAIL}`] as const,
  ]),
  ["home-path", "Notes live in /Users/alice/notes today."],
  ["home-path", "Notes live in /home/alice/notes today."],
  ["home-path", "Notes live in C:\\Users\\alice\\notes today."],
  ["home-path", "The project directory is -Users-alice-project here."],
  ["home-path", "The project directory is -home-alice-project here."],
  ["home-path", "The project directory is C--Users-alice-project here."],
];
const NEGATIVE = [
  `Commit ${"a1b2c3d4e5".repeat(4)} fixed it.`,
  `The digest is ${"0f1e2d3c".repeat(8)}.`,
  "The job runs at 12:30:45 every day.",
  "Use std::vector for the buffer.",
  "Call Feed::Add with the item.",
  "Edit .claude/settings.local.json by hand.",
  "A stay-at-home-mum blog is unrelated.",
  "See example.com for details.",
];
const FLAGGED: readonly (readonly [string, Expected])[] = [
  ["password: CorrectHorseBatteryStaple", both("token")],
  ["password: correctHorseBatteryStaple", both("token")],
  [part("API_KEY=", "AB12CD34", "EF56GH78IJ90"), both("token")],
  ["pwd: a1b2c", both("token")],
  ["password=12345", both("token")],
  ["secret=abc123.def456", both("token")],
  [part("//registry.npmjs.org/:_auth", "Token=", "npm_", "a1".repeat(18)), both("token")],
  [`export GITHUB_TOKEN=${GITHUB_TOKEN}`, both("token")],
  ["The token was ab12cd34ef", both("token")],
  ["Run curl -H 'Authorization: Bearer t0k3n9' https://api.acme.io", both("token")],
  [part("AS", "IA", "Q".repeat(16)), both("token")],
  [part("rk", "_live_", "a1".repeat(12)), both("token")],
  [part("xo", "xe-1-", "a1".repeat(12)), both("token")],
  [part("SG.", "a".repeat(22), ".", "b".repeat(43)), both("token")],
  [part("https://discord.com/api/", "webhooks/123456789/", "Ab_".repeat(10)), both("token")],
  [`https://deploy:${SECRET_VALUE}@registry.acme.io/`, both("token")],
  [`REDIS_URL=redis://:${SECRET_VALUE}@redis:6379/0`, both("token")],
  [`redis://:${SECRET_VALUE}@cache.example.com:6379`, both("token")],
  [`redis://:${SECRET_VALUE}@cache.prod.acme.io:6379`, both("token")],
  ["JWT_SECRET=dev-9f8a7b6c5d4e3f2a1b bun test", both("token")],
  ["API_TOKEN=test-token-123456789 bun test", both("token")],
  ["API_TOKEN=Test-Token-123 bun test", both("token")],
  ["PGPASSWORD=postgres1 psql", both("token")],
  ["The token is test-9f8a7b6c5d4e.", both("token")],
  ["DB_PASSWORD=Tq)8vN#2pL!x", both("token")],
  ["DB_PASSWORD=Tq(8vN#2pL!x", both("token")],
  ['db_password: "Ab|cd1234efgh"', both("token")],
  ["export API_KEY=K>7f2Lq9wZ0pR4", both("token")],
  ["password: HUNTER2HUNTER2X,", both("token")],
  ["TOKEN=ABCDEFGHIJKLMNOP;", both("token")],
  ["secret: JBSWY3DPEHPK3PXP,", both("token")],
  ["DB_PASSWORD=Tq(8)vN#2pL!x", both("token")],
  ["export API_KEY=K<7>f2Lq9wZ0pR4", both("token")],
  ["password: Ab[1]cd!2345", both("token")],
  ["secret=xY(7)Qz9!kL2m", both("token")],
  ["password=Pa(ss)w0rd!99", both("token")],
  ["The password is Spring2024-office", both("token")],
  ["The password is hunter22-staging", both("token")],
  ["The token was a8f3k2l9-prod", both("token")],
  ["The password is Tr0ub4dor-horse", both("token")],
  ["The password is abc123-dev.", both("token")],
  [`The DB_PASSWORD is ${SECRET_VALUE}`, both("token")],
  [`The staging password is: ${SECRET_VALUE}`, both("token")],
  [`${keyLine("BEGIN", "PGP")} BLOCK-----`, both("token")],
  [`${keyLine("END", "RSA")}-----`, both("token")],
  ["Call +1 415 555 0132 for access.", both("phone")],
  ["On-call: +44 7700 900123 2026", both("phone")],
  ["Call +44 20 7946 0958 0900 to 1700", both("phone")],
  ["Call +49 30 1234 5678 9012 ext", both("phone")],
  ["+1 415 555 0132 123 456", both("phone")],
  ["Is the cache in /Users/alice?", both("home-path")],
  ["cd /home/alice", both("home-path")],
  ["/mnt/c/Users/alice/notes", both("home-path")],
  ["/var/home/alice/notes", both("home-path")],
  ["PATH=/usr/bin:/Users/alice/bin", both("home-path")],
  ["alice@box:/home/alice/notes", both("home-path")],
  ["file:///Users/alice/notes", both("home-path")],
  ["db.acme.internal", both("internal-host")],
  ["grafana.local:3000", both("internal-host")],
  ["https://grafana.local/", both("internal-host")],
  ["cache9.corp.internal", both("internal-host")],
  ["this.state.local", both("internal-host")],
];
const FALSE_POSITIVES = [
  "PGPASSWORD=postgres psql -h localhost -c 'select 1'",
  "MINIO_ROOT_PASSWORD=minioadmin bun test tests/storage",
  "API_TOKEN=test-token-123 bun test",
  "JWT_SECRET=dev-secret-1 bun test tests/auth",
  '{"run": "DB_PASSWORD=local_db_pass_2 bun test"}',
  "The test token is test-token-123.",
  "max_tokens: 128000",
  "estimatedTokens: 1048576",
  "input_tokens: 152340",
  "TOKEN_LIMIT=100000",
  "tokenizer: cl100k_base",
  "credential.helper=manager-core",
  "resetPasswordUrl: /auth/reset-password",
  "secretName: registry-credentials",
  "apiKeyHeader: X-Goog-Api-Key",
  "The token is HttpOnly.",
  "The token is GitHub's to issue.",
  "The session token is JWT-signed.",
  "The Bun pin is v1.4.10.",
  "The password is stored in the vault.",
  "Bearer tokens expire after an hour.",
  "The session token is HS256-signed and expires after an hour.",
  "The token is base64url-encoded and 43 characters long.",
  "The token is base64-encoded before it is sent.",
  "The secret is sha256-hashed at rest.",
  "The password is argon2id-hashed.",
  "The secret is 32-bytes of random data.",
  "The token was 32-bytes long.",
  "The api key is AES256-encrypted.",
  "The token is utf8-safe.",
  "The token is base64url.",
  "The token was v2-signed.",
  "The token is hmac-sha256 signed.",
  "The token is HMAC-SHA256 signed.",
  "The token is ES256-signed.",
  "The token was v10-signed.",
  "The secret is 32-bytes-long.",
  "The token was ab12cd3.",
  "The token is 256-bit.",
  "the password is ab12cd3?",
  "token: string",
  "token: SessionToken | null",
  "Its type is `token: SessionToken`.",
  "const input = { token: SessionToken };",
  "token: Uint8Array;",
  "apiKey: config.apiKey",
  "password: z.string().min(8)",
  "const token = tokens[next];",
  "const token = getToken();",
  "secret: config.secrets[0].value",
  "token: headers.get(name).trim()",
  "const shape = { token: tokenSchema };",
  "export const token: ReadonlyArray<string> = [];",
  "token: GITHUB_TOKEN",
  "token: SessionToken|null",
  "token: `GITHUB_TOKEN`",
  "secret: `process.env.FOO`",
  "The workflow passes token: `SessionToken`.",
  "Set the password: `<password>` in the form.",
  "Pass api_key: `$API_KEY` to the client.",
  "The default is password=`changeme` on dev.",
  "Read it as token: `process.env.NPM_TOKEN` in code.",
  "secret: `SECRET_NAME`",
  "const parsed: Map<string, Token> = { token: parse(input, options) };",
  part("NODE_AUTH_TOKEN: $", "{{ secrets.NPM_TOKEN }}"),
  "password=<password>",
  "Files live under /Users/<you>/projects.",
  "cd /home/runner/work",
  "cd /home/node/app",
  "cd /home/ubuntu",
  "cd /home/ec2-user",
  "cd /home/vscode",
  "cd /home/circleci",
  "cd /home/linuxbrew",
  "Gitea keeps repositories in /home/git/repositories on the server.",
  "Codespaces mount the repository under /home/codespace/workspace.",
  "The hydra runner lives in /home/ci/.hydra/runners.",
  "Does CI check out into /home/runner?",
  "It runs as /home/node!",
  "[/home/ubuntu]",
  "The encoded directory is -home-me-repo here.",
  "The server listens on 127.0.0.1:3000.",
  "The documentation address 192.0.2.10 is reserved.",
  "postgres://postgres:postgres@localhost/app",
  "api.default.svc.cluster.local",
  "A task id such as ask-the-reviewer-before-merging-anything stays readable.",
  `Commit ${"a1b2c3d4e5".repeat(4)} fixed it.`,
];
const IMPORT_ONLY: readonly (readonly [string, string])[] = [
  ["guard.local, context.local, session.local, input.local, entry.local and facts.local are members.", "internal-host"],
  ["git clone git@github.com:owner/repo.git", "email"],
  ["Write to someone@example.com about it.", "email"],
  ["Edit src/pages/home/index.tsx for the start page.", "home-path"],
  ["Check the signing key with ssh -T git@github.com before the first push.", "email"],
  ["The remote is ssh://git@github.com/owner/repo.git here.", "email"],
  ["A key type other than sk-ssh-ed25519@openssh.com only warns.", "email"],
  ["Open https://app.acme.io/home/dashboard after login.", "home-path"],
];

function flagsOf(text: string, mode: PrivacyMode): string[] {
  return scanPrivacy(text, mode).map(({ flag }) => flag);
}

describe("the review's scan reproduction", () => {
  test.each(REVIEW_SAMPLES)("%s is flagged in both modes", (_name, text, expected) => {
    for (const mode of MODES) expect(flagsOf(text, mode), mode).toEqual(expected[mode]);
  });

  test.each(KEPT_ON_PURPOSE)("%s stays unflagged in both modes", (_name, text) => {
    for (const mode of MODES) expect(flagsOf(text, mode), mode).toEqual([]);
  });
});

describe("import mode", () => {
  test("is the default and raises exactly today's flags on the import candidates' corpora", () => {
    const positive = POSITIVE.map(([, line]) => line).join("\n");
    expect(scanPrivacy(positive)).toEqual(POSITIVE.map(([flag], index) => ({ flag, line: index + 1 })));
    expect(scanPrivacy(positive, "import")).toEqual(scanPrivacy(positive));
    expect(scanPrivacy(NEGATIVE.join("\n"))).toEqual([]);
  });

  test("keeps flagging code members, git remotes, example addresses and relative home paths", () => {
    for (const [line, flag] of IMPORT_ONLY) expect(flagsOf(line, "import"), line).toEqual([flag]);
  });

  test("leaves the rest of the false-positive corpus clean", () => {
    for (const line of FALSE_POSITIVES) expect(flagsOf(line, "import"), line).toEqual([]);
  });
});

describe("both modes", () => {
  test.each(FLAGGED)("flag %s", (text, expected) => {
    for (const mode of MODES) expect(flagsOf(text, mode), mode).toEqual(expected[mode]);
  });

  test("report a phone number with its line, after the other kinds", () => {
    expect(scanPrivacy("first line\nmail alice@acme.io or call +44 20 7946 0958", "commit")).toEqual([
      { flag: "email", line: 2 },
      { flag: "phone", line: 2 },
    ]);
  });
});

describe("commit mode", () => {
  test("flags nothing in the false-positive corpus", () => {
    for (const line of [...FALSE_POSITIVES, ...IMPORT_ONLY.map(([text]) => text)]) {
      expect(flagsOf(line, "commit"), line).toEqual([]);
    }
  });

  test("folds a zero-width space out of a token before it scans", () => {
    const hidden = part("gh", "p_", "A".repeat(10), ZERO_WIDTH_SPACE, "A".repeat(26));
    expect(flagsOf(`CI uses ${hidden}`, "commit")).toEqual(["token"]);
    expect(flagsOf(`CI uses ${hidden}`, "import")).toEqual([]);
  });
});

describe("redactPrivate", () => {
  test("replaces a token's value, a home directory prefix and an e-mail address", () => {
    expect(redactPrivate(`GITHUB_TOKEN=${GITHUB_TOKEN} in /Users/alice/repo for alice@acme.io`)).toBe(
      "GITHUB_TOKEN=<redacted token> in ~/repo for <redacted email>",
    );
  });

  test("replaces URL credentials, an internal host, an IP address, a phone number and an encoded home directory", () => {
    expect(redactPrivate(`https://deploy:${SECRET_VALUE}@registry.acme.io/`)).toBe(
      "https://<redacted token>@registry.acme.io/",
    );
    expect(redactPrivate(`redis://:${SECRET_VALUE}@redis:6379/0`)).toBe("redis://<redacted token>@redis:6379/0");
    expect(redactPrivate("Is the cache in /Users/alice? Or [/home/bob]?")).toBe("Is the cache in ~? Or [~]?");
    expect(redactPrivate("cannot reach cache9.corp.internal at 10.0.0.5")).toBe(
      "cannot reach <redacted internal-host> at <redacted ip-address>",
    );
    expect(redactPrivate("call +44 7700 900123 now")).toBe("call <redacted phone> now");
    expect(redactPrivate("see -Users-alice-project")).toBe("see <redacted home-path>-project");
    expect(redactPrivate("C:\\Users\\alice\\notes")).toBe("~\\notes");
  });

  test("keeps lines without a match byte for byte and redacts only the lines that hold one", () => {
    const text = `Ｆｕｌｌ width stays\npassword: ${SECRET_VALUE}\n/home/node/app stays`;
    expect(redactPrivate(text)).toBe("Ｆｕｌｌ width stays\npassword: <redacted token>\n/home/node/app stays");
  });

  test("replaces a whole private key block, or the body that a tail kept before its END line, with one redaction", () => {
    expect(redactPrivate(`$ cat deploy.key\n${OPENSSH_KEY}\nexit 1`)).toBe(
      "$ cat deploy.key\n<redacted token>\nexit 1",
    );
    expect(redactPrivate(`key: ${PGP_KEY}`)).toBe("key: <redacted token>");
    expect(redactPrivate(`Is it valid?\n${OPENSSH_KEY.split("\n").slice(0, 3).join("\n")}`)).toBe(
      "Is it valid?\n<redacted token>",
    );
    const cut = [...KEY_BODY.slice(1), `${keyLine("END", "OPENSSH")}-----`].join("\n");
    expect(redactPrivate(`FAILED\n${cut}\nexit 1`)).toBe("FAILED\n<redacted token>\nexit 1");
    for (const line of KEY_BODY) expect(redactPrivate(`${OPENSSH_KEY}\n${PGP_KEY}`)).not.toContain(line);
  });

  test.each(CUT_TAILS)("drops the key body that a tail kept before an END line that is %s", (_name, text, expected) => {
    const once = redactPrivate(text);
    expect(once).toBe(expected);
    for (const line of KEY_BODY) expect(once).not.toContain(line.slice(CUT_AT));
    expect(redactPrivate(once)).toBe(once);
  });

  test("redacts a home path glued to another match in one call", () => {
    expect(redactPrivate("box-1.lan/Users/alice/repo")).toBe("<redacted internal-host>~/repo");
    expect(redactPrivate("+44 20 7946 0958 2026 at 10.20.30.40 in C:\\Users\\carol\\x")).toBe(
      "<redacted phone> 2026 at <redacted ip-address> in ~\\x",
    );
  });

  test("leaves nothing that the commit-mode scan flags, and a second pass changes nothing", () => {
    const lines = [
      ...REVIEW_SAMPLES.map(([, text]) => text),
      ...POSITIVE.map(([, text]) => text),
      ...FLAGGED.map(([text]) => text),
      part("CI uses ", "gh", "p_", "A".repeat(10), ZERO_WIDTH_SPACE, "A".repeat(26)),
    ];
    for (const line of lines) {
      const once = redactPrivate(line);
      expect(flagsOf(once, "commit"), line).toEqual([]);
      expect(redactPrivate(once), line).toBe(once);
    }
  });

  test("does the same for every pair of flagged samples glued together", () => {
    const samples = [...REVIEW_SAMPLES.map(([, text]) => text), ...FLAGGED.map(([text]) => text)];
    for (const left of samples) {
      for (const right of samples) {
        for (const glue of GLUES) {
          const line = `${left}${glue}${right}`;
          const once = redactPrivate(line);
          expect(flagsOf(once, "commit"), line).toEqual([]);
          expect(redactPrivate(once), line).toBe(once);
        }
      }
    }
  });
});
