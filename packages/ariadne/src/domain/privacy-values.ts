export const SECRET_KEYWORD =
  "(?:secret[_-]?key[_-]?base|secret[_-]?key|client[_-]?secret|api[_-]?key|access[_-]?key|private[_-]?key|passphrase|password|passwd|pwd|credentials?|secret|token)";

const LONG_VALUE_CHARS = 12;
const LONG_BEARER_CHARS = 20;
const PASSWORD_KEYWORD = /^(?:password|passwd|pwd|passphrase)$/i;
const PLACEHOLDER_START = /^[<${%*]/;
const MASKED = /^[xX*]+$/;
const PLACEHOLDER_WORDS: ReadonlySet<string> = new Set([
  "changeme",
  "redacted",
  "example",
  "null",
  "none",
  "true",
  "false",
  "string",
  "number",
  "undefined",
  "password",
  "pass",
  "secret",
  "token",
]);
const DEVELOPMENT_VALUE = /^(?:test|dev|dummy|fake|mock|sample|demo|local)(?:[-_](?:[a-z]+|\d{1,4}))+$/;
const PUBLIC_DEFAULTS: ReadonlySet<string> = new Set(["postgres", "minioadmin"]);
const REFERENCE_PREFIX = /^(?:process\.env|env\.|secrets\.|vars\.|os\.environ)/;
const YOUR_PLACEHOLDER = /^your[_-]/i;
const MEMBER_PATH = /^[A-Za-z_$]+(?:\??\.[A-Za-z_$]+)+$/;
const CODE_MEMBER = /\??\.[A-Za-z_$]+/;
const CODE_ACCESS = /\((?:[\w$.:'"?|<>[\]-]|,\s*)*\)|\[[\w$.'"-]*\]|<(?:[\w$.?|<>[\]]|,\s*)*>/;
const CODE_SHAPE = new RegExp(
  `^[A-Za-z_$]+(?:${CODE_MEMBER.source})*(?:${CODE_ACCESS.source})(?:${CODE_MEMBER.source}|${CODE_ACCESS.source})*`,
);
const VARIABLE_NAME = /^[A-Z]+(?:_[A-Z]+)+$/;
const TYPE_NAME = "(?=[A-Za-z0-9]*[a-z])(?:[A-Z][a-z]*(?:[A-Z][a-z]*|\\d+(?=[A-Z]))*|[a-z]+(?:[A-Z][a-z]*)+)";
const ANNOTATION = new RegExp(
  `^(${TYPE_NAME}(?:\\[\\])*(?:\\s*\\|\\s*(?:${TYPE_NAME}|[a-z]+)(?:\\[\\])*)*)(\\s*(?:[|;,)>}\`]|\\[\\]))?`,
);
const COMPOSED_TYPE = /[|[]/;
const QUOTE = /["']/;
const VERSION = /^v?\d+(?:\.\d+)+$/;
const PATH_START = /^(?:\/|~\/|\.\.?\/)/;
const URL_START = /^[a-z][a-z0-9+.-]*:\/\//i;
const URL_USER_INFO = /^[a-z][a-z0-9+.-]*:\/\/[^\s/@]*:[^\s/@]*@/i;
const PLAIN_NUMBER = /^\d+$/;
const DIGIT = /\d/;
const LETTER = /[A-Za-z]/;
const MIN_STATED_CHARS = 8;
const SIZE = /^\d+-?(?:bits?|bytes?|chars?|characters|digits?)(?:-[a-z]+)*$/i;
const VERSION_CODE = /^v\d{1,3}$/;
const LOWER_WORD = /^[a-z]+$/;
const PART_SEPARATOR = "-";
const ALGORITHMS: ReadonlySet<string> = new Set([
  "aes128",
  "aes192",
  "aes256",
  "argon2",
  "argon2d",
  "argon2i",
  "argon2id",
  "base32",
  "base58",
  "base64",
  "base64url",
  "bcrypt",
  "blake2b",
  "blake2s",
  "blake3",
  "chacha20",
  "crc32",
  "ed25519",
  "ed448",
  "es256",
  "es256k",
  "es384",
  "es512",
  "hs256",
  "hs384",
  "hs512",
  "md5",
  "p256",
  "p384",
  "p521",
  "pbkdf2",
  "poly1305",
  "ps256",
  "ps384",
  "ps512",
  "rs256",
  "rs384",
  "rs512",
  "rsa2048",
  "rsa3072",
  "rsa4096",
  "scrypt",
  "secp256k1",
  "secp256r1",
  "sha1",
  "sha224",
  "sha256",
  "sha3",
  "sha384",
  "sha512",
  "utf16",
  "utf8",
  "x25519",
  "x448",
  "x509",
  "xchacha20",
]);
const SLUG = /^[A-Za-z]+(?:[-_](?:[A-Za-z]+|\d+))+$/;
const LOOPBACK_IPV4 = /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/;
const LOOPBACK_NAMES: ReadonlySet<string> = new Set(["localhost", "[::1]"]);
const LOCALHOST_SUFFIX = ".localhost";
const EXEMPT_IPV4: ReadonlySet<string> = new Set(["0.0.0.0"]);
const EXEMPT_IPV4_PREFIXES: readonly string[] = ["127.", "192.0.2.", "198.51.100.", "203.0.113."];
const EXEMPT_IPV6: ReadonlySet<string> = new Set(["::", "::1"]);
const DOCUMENTATION_IPV6 = /^2001:0?db8:/i;
const PLACEHOLDER_USER_START = /^[<${%]/;
const SERVICE_USERS: ReadonlySet<string> = new Set([
  "user",
  "username",
  "runner",
  "me",
  "you",
  "shared",
  "node",
  "bun",
  "ubuntu",
  "ec2-user",
  "vscode",
  "circleci",
  "linuxbrew",
  "app",
  "git",
  "ci",
  "codespace",
  "gitpod",
  "coder",
  "vagrant",
  "pi",
  "jovyan",
]);
const CLUSTER_LOCAL = "cluster.local";
const RESERVED_DOMAINS: readonly string[] = ["example.com", "example.net", "example.org"];
const RESERVED_TOP_LEVELS: ReadonlySet<string> = new Set(["example", "test", "invalid", "localhost"]);
const LABEL_SEPARATOR = ".";

export function isPlaceholder(value: string): boolean {
  return (
    PLACEHOLDER_START.test(value) ||
    MASKED.test(value) ||
    PLACEHOLDER_WORDS.has(value.toLowerCase()) ||
    isDevelopmentValue(value) ||
    REFERENCE_PREFIX.test(value) ||
    YOUR_PLACEHOLDER.test(value) ||
    MEMBER_PATH.test(value) ||
    VARIABLE_NAME.test(value)
  );
}

export function isNonValue(value: string, keyword: string, line: string, start: number): boolean {
  return (
    isPlaceholder(value) ||
    isCode(value, line, start) ||
    VERSION.test(value) ||
    isPathOrPlainUrl(value) ||
    (PLAIN_NUMBER.test(value) && !PASSWORD_KEYWORD.test(keyword))
  );
}

export function isSecretValue(value: string, keyword: string, line: string, start: number): boolean {
  const shaped = DIGIT.test(value) || value.length >= LONG_VALUE_CHARS;
  return shaped && !isNonValue(value, keyword, line, start);
}

export function isStatedValue(value: string): boolean {
  return (
    value.length >= MIN_STATED_CHARS &&
    LETTER.test(value) &&
    DIGIT.test(value) &&
    !VERSION.test(value) &&
    !isDevelopmentValue(value) &&
    !isDescriptive(value)
  );
}

export function isKeyLike(value: string): boolean {
  return LETTER.test(value) && DIGIT.test(value) && !value.startsWith("/") && !SLUG.test(value);
}

export function isBearerValue(value: string): boolean {
  return DIGIT.test(value) || value.length >= LONG_BEARER_CHARS;
}

export function isLoopbackHost(host: string): boolean {
  const lower = host.toLowerCase();
  return LOOPBACK_NAMES.has(lower) || lower.endsWith(LOCALHOST_SUFFIX) || LOOPBACK_IPV4.test(lower);
}

export function isExemptIpv4(address: string): boolean {
  return EXEMPT_IPV4.has(address) || EXEMPT_IPV4_PREFIXES.some((prefix) => address.startsWith(prefix));
}

export function isExemptIpv6(address: string): boolean {
  return EXEMPT_IPV6.has(address) || DOCUMENTATION_IPV6.test(address);
}

export function isExemptHomeUser(user: string): boolean {
  return PLACEHOLDER_USER_START.test(user) || SERVICE_USERS.has(user.toLowerCase());
}

export function isClusterLocal(host: string): boolean {
  const lower = host.toLowerCase();
  return lower === CLUSTER_LOCAL || lower.endsWith(`${LABEL_SEPARATOR}${CLUSTER_LOCAL}`);
}

export function isReservedDomain(domain: string): boolean {
  const lower = domain.toLowerCase();
  const reserved = RESERVED_DOMAINS.some((name) => lower === name || lower.endsWith(`${LABEL_SEPARATOR}${name}`));
  return reserved || RESERVED_TOP_LEVELS.has(lower.split(LABEL_SEPARATOR).at(-1) ?? "");
}

function isCode(value: string, line: string, start: number): boolean {
  if (QUOTE.test(line.charAt(start - 1))) return false;
  const rest = line.slice(start);
  const code = CODE_SHAPE.exec(rest)?.[0] ?? "";
  return code.length >= value.length || isAnnotation(value, rest);
}

function isAnnotation(value: string, rest: string): boolean {
  const match = ANNOTATION.exec(rest);
  const type = match?.[1];
  if (type === undefined || type.length < value.length) return false;
  return match?.[2] !== undefined || COMPOSED_TYPE.test(type);
}

function isDescriptive(value: string): boolean {
  if (SIZE.test(value)) return true;
  const parts = value.toLowerCase().split(PART_SEPARATOR);
  const described = parts.every((piece) => isCodeName(piece) || PLAIN_NUMBER.test(piece) || LOWER_WORD.test(piece));
  return described && parts.some(isCodeName);
}

function isCodeName(piece: string): boolean {
  return ALGORITHMS.has(piece) || VERSION_CODE.test(piece);
}

function isDevelopmentValue(value: string): boolean {
  return DEVELOPMENT_VALUE.test(value) || PUBLIC_DEFAULTS.has(value);
}

function isPathOrPlainUrl(value: string): boolean {
  return PATH_START.test(value) || (URL_START.test(value) && !URL_USER_INFO.test(value));
}
