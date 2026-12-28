import type { Pattern } from "./pattern-list";
import { pick, type Random, textMaker } from "./pattern-texts";

type Maker = () => string;

const LETTERS = "abcdefghijklmnopqrstuvwxyz";
const UPPER = LETTERS.toUpperCase();
const DIGITS = "0123456789";
const HEX = `${DIGITS}abcdef`;
const ALPHANUMERIC = `${UPPER}${LETTERS}${DIGITS}`;
const BASE64 = `${ALPHANUMERIC}+/`;
const glued = (...pieces: string[]) => pieces.join("");
const PREFIXES = [
  ...["p_", "o_", "u_", "s_", "r_"].map((end) => glued("gh", end)),
  glued("github", "_pat_"),
  glued("gl", "pat-"),
  glued("np", "m_"),
  glued("s", "k-"),
];
const KEYWORDS = [
  "secret_key_base",
  "secretKeyBase",
  "secret-key",
  "client_secret",
  "clientSecret",
  "api_key",
  "apikey",
  "apiKey",
  "access_key",
  "ACCESS-KEY",
  "private_key",
  "passphrase",
  "password",
  "PASSWORD",
  "passwd",
  "pwd",
  "credential",
  "credentials",
  "secret",
  "token",
  "Token",
  "api key",
  "max_tokens",
  "tokenizer",
];
const BEFORE_KEYWORD = ["", "", "DB_", "npm.", "_auth", '"', "'", "//registry.npmjs.org/:_auth", "x-", "é", "my "];
const SEPARATORS = [
  "=",
  ":",
  ": ",
  " = ",
  " => ",
  "=>",
  ' "',
  "\t",
  " ",
  " is ",
  " was: ",
  " is: ",
  ":=",
  "= '",
  ': "',
  ":`",
];
const ENDS = ["", "", ".", ",", ";", ")", '"', "'", "`", "!", "?", "]", "}", ">", ").", " |", "[]", "|null", "\r"];
const VALUES = [
  "changeme",
  "Redacted",
  "example",
  "null",
  "undefined",
  "xxxxxxxx",
  "XXXX****",
  "********",
  "test-token-123",
  "test-token-12345",
  "dev_secret",
  "local_db_pass_2",
  "postgres",
  "postgres1",
  "minioadmin",
  "process.env.TOKEN",
  "env.API_KEY",
  "secrets.NPM_TOKEN",
  "vars.X1",
  "os.environ['A1']",
  "your-api-key-123456",
  "YOUR_TOKEN",
  "yourself12",
  "config.secrets",
  "config?.apiKey.value",
  "GITHUB_TOKEN",
  "GITHUB_TOKEN_2",
  "getToken()",
  "tokens[next]",
  "z.string().min(8)",
  "headers.get(name).trim()",
  "Map<string, Token>",
  "parse(input, options)",
  "SessionToken",
  "SessionToken | null",
  "SessionToken|null",
  "Uint8Array",
  "string[]",
  "tokenSchema",
  "v1.4.10",
  "1.2.3",
  "10.0.0.1",
  "./path/to/key1",
  "~/.ssh/id_1",
  "../a1",
  "/run/secrets/db1",
  "https://example.com/reset1",
  "https://me:pass1word@host",
  "https://:::@x1",
  "12345",
  "128000",
  "HS256-signed",
  "sha256-hashed",
  "32-bytes",
  "32-bytes-long",
  "256bits",
  "v2-signed",
  "v1234-signed1",
  "base64url",
  "hmac-sha256",
  "HttpOnly",
  "JWT-signed",
  "registry-credentials",
  "correct-horse-battery",
  "abc123-dev",
  "<password>",
  "$API_KEY",
  glued("$", "{{ secrets.X }}"),
  "%PASSWORD1%",
  "{token1}",
  "Tq)8vN#2pL!x",
  "Ab|cd1234efgh",
  "K>7f2Lq9wZ0pR4",
  "Pa(ss)w0rd!99",
  "Zażółć1gęślą",
  "пароль1пароль",
  "пароль",
  "密码密码1234",
  "🦊🦊🦊1",
  "🦊🦊🦊🦊🦊🦊",
];
const USERS = [
  "alice",
  "bob.smith",
  "runner",
  "Runner",
  "<you>",
  glued("$", "{USER}"),
  "%USERNAME%",
  "ubuntu",
  "me",
  "git",
  "ż",
  "ec2-user",
  "a",
  "🦊",
  "*",
  "alice.",
];
const DOMAINS = [
  "acme.io",
  "mail.acme.co.uk",
  "example.org",
  "EXAMPLE.com",
  "sub.example.net",
  "openssh.com",
  "a.test",
  "x.localhost",
  "github.com",
  "b.c",
  "acme.i",
];
const SUFFIXES = [
  "internal",
  "local",
  "lan",
  "localdomain",
  glued("home", ".arpa"),
  "corp",
  "intranet",
  glued("ts", ".net"),
  "LOCAL",
  "cluster.local",
  "internals",
  "com",
];
const LABELS = [
  "db",
  "db7",
  "box-1",
  "state",
  "this",
  "grafana",
  "a",
  "x_y",
  "-a",
  "a-",
  "api.default.svc",
  "cache9.corp",
  "ż",
];
const ADDRESSES = [
  "10.0.0.5",
  "127.0.0.1",
  "0.0.0.0",
  "192.0.2.10",
  "198.51.100.7",
  "203.0.113.9",
  "256.1.1.1",
  "1.2.3.4.5",
  "01.2.3.4",
  "8.8.8.8",
  "172.16.0.1.",
  "192.168.1.300",
];
const LONG_ADDRESSES = [
  "::1",
  "::",
  "fe80::1a2b",
  "fd00:1234::abcd:1",
  "2001:db8::1",
  "2001:0DB8::1234",
  "a:b:c:d:e:f:1:234",
  "1:2:3:4:5:6:7:8",
  "12:30:45",
  "std::vector",
  "Feed::Add1",
  "abc::",
  "dead:beef::",
];
const PHONES = [
  "+44 7700 900123",
  "+1 415 555 0132",
  "+1 (415) 555-0132",
  "+49 30 1234 5678 9012",
  "+44 20 7946 0958 2026",
  "+1 2",
  "+1234567",
  "+12345678",
  "++44 7700 900123",
  "+48-600-000-000",
  "+1.415.555.0132.99.1",
];
const HOSTS = [
  "localhost",
  "127.0.0.1",
  "[::1]",
  "db.acme.io",
  "[fe80::1]",
  "app.localhost",
  "127.0.0.1.x",
  "redis",
  "LOCALHOST",
  "x",
];
const SCHEMES = ["https", "http", "postgres", "redis", "ssh", "HTTPS", "git+ssh", "x-1"];
const GLUES = [
  "",
  "",
  " ",
  " ",
  " ",
  "\n",
  "\n",
  "/",
  ":",
  "(",
  ")",
  "@",
  "=",
  ",",
  '"',
  "'",
  "`",
  ".",
  "-",
  "_",
  "\t",
  "é",
  "🦊",
  "\u2028",
  "\u00a0",
  "\r\n",
  "\\",
  "|",
  "+",
  "//",
];
const WORDS = [
  "The",
  "password",
  "is",
  "stored",
  "in",
  "Bearer",
  "token",
  "see",
  "http:",
  "https:",
  "file://",
  "PATH=/usr/bin:",
  "mnt/c",
  "/var",
  "secret",
  "+",
  "@",
  "ﬁne",
  "Ｆｕｌｌ",
  "0",
  "a1b2c3d4e5",
];
const INVISIBLE = [
  "\u200b",
  "\u00ad",
  "\u200d",
  "\u2060",
  "\ufeff",
  "\u034f",
  "\ufe0f",
  "\u{e0001}",
  "\u3164",
  "\u180e",
];
const FORMS = ["NFC", "NFD", "NFKC", "NFKD"];
const LOOK_ALIKES: Record<string, string[]> = {
  "/": ["／", "⁄"],
  ":": ["：", "﹕"],
  "@": ["＠", "﹫"],
  ".": ["．", "․", "。"],
  K: ["K"],
  k: ["ₖ"],
  s: ["ſ"],
  S: ["Ｓ", "Ⓢ"],
  "-": ["‐", "－", "﹣"],
  "=": ["＝", "⁼"],
};
const FULL_WIDTH = 0xfee0;
const BOLD_CAPITAL = 0x1d400;
const BOLD_SMALL = 0x1d41a;
const LABELS_OF_KEYS = ["", "RSA ", "OPENSSH ", "PGP ", "EC 2 ", "rsa "];
const LINE_LEADS = [
  "",
  "",
  "    ",
  "\t",
  "web-1  | ",
  "web-12 | ",
  "2026-12-16T10:00:01.125Z ",
  "2026-12-16T10:00:02Z ",
  "> ",
  "- ",
  "\u00a0",
  "é ",
];
const BODY_LENGTHS = [0, 1, 4, 15, 16, 17, 40, 64, 64, 64];
const LONGEST_VALUE = 40;
const MOST_PIECES = 4;
const ALL_KINDS = 16;

export function privacyTexts(next: Random, patterns: readonly Pattern[]): { key: Maker; line: Maker } {
  const makers = patterns.map((pattern) => textMaker(next, pattern));
  const chance = (one: number) => next(one) === 0;
  const letters = (from: string, length: number) => Array.from({ length }, () => pick(next, [...from])).join("");
  const near = (length: number) => length - 1 + next(3);
  const value = () => {
    const kind = next(5);
    if (kind < 2) return pick(next, VALUES);
    if (kind === 2) return letters(ALPHANUMERIC, 1 + next(LONGEST_VALUE));
    return kind === 3 ? letters(`${BASE64}=_-.!#$`, 1 + next(LONGEST_VALUE)) : pick(next, makers)();
  };
  const shaped = () =>
    pick(next, [
      () => `${pick(next, PREFIXES)}${letters(`${ALPHANUMERIC}_-`, near(20))}`,
      () => `${pick(next, [glued("AK", "IA"), glued("AS", "IA")])}${letters(`${UPPER}${DIGITS}`, near(16))}`,
      () => ["ey", "", ""].map((start) => `${start}${start && "J"}${letters(`${ALPHANUMERIC}_-`, near(12))}`).join("."),
      () => `${pick(next, ["s", "r"])}k_${pick(next, ["live", "test"])}_${letters(ALPHANUMERIC, near(16))}`,
      () => `${glued("AI", "za")}${letters(`${ALPHANUMERIC}_-`, near(35))}`,
      () => `${glued("xa", "pp-")}${letters(`${ALPHANUMERIC}-`, near(20))}`,
      () => `${glued("xo", "x")}${pick(next, [..."abeoprsz"])}-${letters(`${ALPHANUMERIC}-`, near(10))}`,
      () => `${glued("hooks.", "slack.com/", "services/")}${letters(`${ALPHANUMERIC}/`, near(20))}`,
      () =>
        `discord${pick(next, ["", "app"])}.com/api/webhooks/${letters(DIGITS, next(4))}/${letters(`${ALPHANUMERIC}_-`, near(20))}`,
      () => `${glued("S", "G.")}${letters(`${ALPHANUMERIC}_-`, near(16))}.${letters(`${ALPHANUMERIC}_-`, near(16))}`,
      () =>
        `${pick(next, ["Bearer", "bearer", "BEARER", "xBearer"])} ${letters(`${ALPHANUMERIC}._~+/-`, near(6))}${pick(next, ["", "=", "=="])}`,
    ])();
  const named = () =>
    `${pick(next, BEFORE_KEYWORD)}${pick(next, KEYWORDS)}${pick(next, ["", "", '"', "s", "1"])}${pick(next, SEPARATORS)}${value()}${pick(next, ENDS)}`;
  const url = () =>
    `${pick(next, SCHEMES)}://${pick(next, ["", "user", "a.b", "é"])}${pick(next, [":", ":", "@", ""])}${value()}@${pick(next, HOSTS)}${pick(next, ["", ":6379/0", "/x", "?q"])}`;
  const home = () => {
    const user = pick(next, USERS);
    return pick(next, [
      `/Users/${user}`,
      `/home/${user}`,
      `/Users/${user}/`,
      `/home/${user}/x/home/${pick(next, USERS)}/y`,
      `C:\\Users\\${user}\\x`,
      `-Users-${user}-project`,
      `-home-${user}-x`,
      `C--Users-${user}-x`,
      `https://app.acme.io/home/${user}/x`,
      `HTTP://acme/home/${user}`,
      `src/home/${user}/x`,
      `file:///Users/${user}/x`,
    ]);
  };
  const address = () =>
    pick(next, [
      () => `${pick(next, ["alice", "git", "a.b+c", "%x", "é", "GIT"])}@${pick(next, DOMAINS)}`,
      () => `${pick(next, LABELS)}.${pick(next, SUFFIXES)}${pick(next, ["", ":3000", "/", ".x", "-x", "@", "."])}`,
      () => pick(next, ADDRESSES),
      () => pick(next, LONG_ADDRESSES),
      () => pick(next, PHONES),
      () => Array.from({ length: 4 }, () => next(260)).join("."),
      () => Array.from({ length: 2 + next(8) }, () => letters(HEX, next(5))).join(":"),
      () => `+${letters(`${DIGITS}${DIGITS} -.()`, next(24))}`,
    ])();
  const alike = (text: string) =>
    [...text]
      .map((character) => {
        if (!chance(4)) return character;
        const known = LOOK_ALIKES[character];
        if (known !== undefined && chance(2)) return pick(next, known);
        const code = character.charCodeAt(0);
        if (UPPER.includes(character) && chance(2))
          return String.fromCodePoint(BOLD_CAPITAL + UPPER.indexOf(character));
        if (LETTERS.includes(character) && chance(2))
          return String.fromCodePoint(BOLD_SMALL + LETTERS.indexOf(character));
        return code > 0x20 && code < 0x7f ? String.fromCharCode(code + FULL_WIDTH) : character;
      })
      .join("");
  const inserted = (text: string, signs: readonly string[]) => {
    const at = next(text.length + 1);
    return `${text.slice(0, at)}${pick(next, signs)}${text.slice(at)}`;
  };
  const changed = (text: string) => {
    const at = next(text.length + 1);
    switch (next(14)) {
      case 0:
        return text.slice(0, at);
      case 1:
        return text.slice(at);
      case 2:
        return alike(text);
      case 3:
        return inserted(inserted(text, INVISIBLE), INVISIBLE);
      case 4:
        return text.normalize(pick(next, FORMS));
      case 5:
        return inserted(text, ["\n", "\r\n", "\\\n", "\u2028"]);
      case 6:
        return inserted(text, [..."\"'`,;:.=/@- \t()[]{}<>|\\é🦊0aA_+"]);
      case 7:
        return chance(2) ? text.toUpperCase() : text.toLowerCase();
      case 8: {
        const quote = pick(next, ['"', "'", "`", "(", "<"]);
        return `${quote}${text}${quote}`;
      }
      default:
        return text;
    }
  };
  const piece = () => {
    const kind = next(ALL_KINDS);
    if (kind < 3) return shaped();
    if (kind < 7) return named();
    if (kind < 9) return url();
    if (kind < 11) return home();
    if (kind < 13) return address();
    return kind === 13 ? pick(next, WORDS) : pick(next, makers)();
  };
  const line = () => {
    let text = "";
    for (let left = 1 + next(MOST_PIECES); left > 0; left -= 1) text += `${changed(piece())}${pick(next, GLUES)}`;
    return text.toWellFormed();
  };
  const mark = (word: string) =>
    `${chance(8) ? "-" : ""}-----${word} ${pick(next, LABELS_OF_KEYS)}${["PRIVATE", "KEY"].join(" ")}${pick(next, ["", "", "", " BLOCK", " BLOC", "S"])}${pick(next, ["-----", "-----", "-----", "----", "------"])}`;
  const body = () => {
    const joint = pick(next, ["\n", "\n", "\n", "\\n", " ", "\\r\\n", "\t", "\r\n"]);
    const parts = Array.from({ length: next(5) }, () => {
      const chunk = letters(`${BASE64}=`, pick(next, BODY_LENGTHS));
      return `${joint.includes("\n") ? pick(next, LINE_LEADS) : ""}${chunk}${chance(6) ? "  " : ""}`;
    });
    return parts.join(joint) + (parts.length > 0 ? joint : "");
  };
  const key = () => {
    let text = chance(3) ? `${line()}\n` : "";
    for (let left = 1 + next(3); left > 0; left -= 1) {
      if (!chance(3)) text += `${pick(next, LINE_LEADS)}${mark("BEGIN")}${pick(next, ["\n", "\n", "\\n", " "])}`;
      text += body();
      if (!chance(4)) text += `${pick(next, LINE_LEADS)}${mark("END")}${pick(next, ["\n", "", " ", "\\n", '"'])}`;
    }
    if (chance(3)) text += line();
    const from = chance(3) ? next(text.length) : 0;
    return (chance(4) ? changed(text.slice(from)) : text.slice(from)).toWellFormed();
  };
  return { key, line };
}
