import type { PrivacyFlagName, PrivacyMode } from "./privacy";
import {
  isBearerValue,
  isClusterLocal,
  isExemptHomeUser,
  isExemptIpv4,
  isExemptIpv6,
  isKeyLike,
  isLoopbackHost,
  isNonValue,
  isPlaceholder,
  isReservedDomain,
  isSecretValue,
  isStatedValue,
  SECRET_KEYWORD,
} from "./privacy-values";

export type Finding = { flag: PrivacyFlagName; start: number; end: number; home: boolean };

type Found = { text: string; start: number; end: number };
type Finder = (line: string, mode: PrivacyMode) => Finding[];

const OCTET = "(?:25[0-5]|2[0-4]\\d|1\\d\\d|[1-9]?\\d)";
export const INTERNAL_HOST_SUFFIXES: readonly string[] = [
  "internal",
  "local",
  "lan",
  "localdomain",
  "home.arpa",
  "corp",
  "intranet",
  "ts.net",
];
const KEY_LABEL = "[A-Z0-9 ]*PRIVATE KEY(?: BLOCK)?-----";
export const PRIVATE_KEY_LINE = new RegExp(`-----(?:BEGIN|END) ${KEY_LABEL}`);
export const KEY_BLOCKS = new RegExp(`-----BEGIN ${KEY_LABEL}[\\s\\S]*?(?:-----END ${KEY_LABEL}|$)`, "g");
export const KEY_ENDS = new RegExp(`-----END ${KEY_LABEL}`, "g");
export const EMAIL_PATTERN = /(?<![A-Za-z0-9._%+-])[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/;
export const IPV4_PATTERN = new RegExp(`(?<![\\d.])(?:${OCTET}\\.){3}${OCTET}(?!\\d|\\.\\d)`);
const INTERNAL_SUFFIXES = INTERNAL_HOST_SUFFIXES.map((suffix) => suffix.replaceAll(".", "\\."));
const INTERNAL_HOST = `(?<![A-Za-z0-9.-])(?:[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?\\.)+(?:${INTERNAL_SUFFIXES.join("|")})(?![A-Za-z0-9-]|\\.[A-Za-z0-9])`;
const TOKEN_PREFIXES = ["ghp_", "gho_", "ghu_", "ghs_", "ghr_", "github_pat_", "glpat-", "npm_", "sk-"];
const HEX_AND_COLONS = /(?<![0-9A-Fa-f:])[0-9A-Fa-f:]+(?![0-9A-Fa-f:])/g;
const DOUBLE_COLON = "::";
const IPV6_FULL_COLONS = 7;
const HEX_GROUP = /(?:^|:)[0-9A-Fa-f]{3,4}(?=:|$)/;
const DECIMAL_DIGIT = /\d/g;

const EMAILS = new RegExp(EMAIL_PATTERN.source, "g");
const IPV4_ADDRESSES = new RegExp(IPV4_PATTERN.source, "g");
const INTERNAL_HOSTS = new RegExp(INTERNAL_HOST, "gi");
const DIGIT_OR_HYPHEN = /[\d-]/;
const MIN_HOST_LABELS = 3;
const MIN_ASSIGNED_CHARS = 8;
const VALUE_TRAILER = /[)\]}>:.?]+$/;
const BEFORE_AUTHORITY = /(?:@|\/\/)$/;
const PORT_AFTER = /^:\d/;
const GIT_USER = "git";
const OPENSSH_DOMAIN = "openssh.com";
const AT = "@";

const SHAPED_TOKENS: readonly RegExp[] = [
  new RegExp(`(?<![A-Za-z0-9])(?:${TOKEN_PREFIXES.join("|")})[A-Za-z0-9_-]{20,}`, "g"),
  /(?:AKIA|ASIA)[A-Z0-9]{16}/g,
  new RegExp(PRIVATE_KEY_LINE.source, "g"),
  /eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g,
  /(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{16,}/g,
  /AIza[0-9A-Za-z_-]{35}/g,
  /xapp-[0-9A-Za-z-]{20,}/g,
  /xox[abeoprs]-[0-9A-Za-z-]{10,}/g,
  /hooks\.slack\.com\/services\/[A-Za-z0-9/]{20,}/g,
  /discord(?:app)?\.com\/api\/webhooks\/\d+\/[\w-]{20,}/g,
  /SG\.[\w-]{16,}\.[\w-]{16,}/g,
];
const BEARER = /\b[Bb]earer\s+([A-Za-z0-9._~+/-]{6,}=*)/dg;
const URL_CREDENTIALS = /(?<![a-z0-9+.-])[a-z][a-z0-9+.-]*:\/\/(([^\s/:@]*):([^\s/@]+))@(\[[^\]\s]*\]|[^\s/:?#]+)/dgi;
const NAMED = new RegExp(
  `(?<![A-Za-z0-9_.-])["']?[A-Za-z0-9_.-]*?(${SECRET_KEYWORD})["']?[ \\t]*(?:=>|=|:)[ \\t]*["']?([^\\s"'\`,;]+)`,
  "dgi",
);
const ASSIGNED = /(token|secret|password|passwd|api_key|apikey)[ \t]*[=:][ \t]*(\S{8,})/dgi;
const ASSIGNED_VALUE = /^["'`]?([^\s"'`,;]+)/d;
const STATED =
  /(?<![A-Za-z0-9_.-])[A-Za-z0-9_.-]*?(?:password|passphrase|passwd|secret|token|api[ _-]?key)\s+(?:is|was):?\s+["'`]?([^\s"'`,;]+)/dgi;
const SPACED = new RegExp(
  `(?<![A-Za-z0-9_.-])[A-Za-z0-9_.-]*?(${SECRET_KEYWORD})[ \\t]+([A-Za-z0-9+/=_-]{20,})(?![A-Za-z0-9+/=_-])`,
  "dgi",
);
const HOME_DIRECTORY = /\/(?:Users|home)\/([^/\s]+)\//dg;
const BARE_HOME = /\/(?:Users|home)\/([^/\s:'"`),;?!\]}>]+?)(?=$|[\s:'"`),;?!\]}>]|\.(?:\s|$))/dg;
const PATH_BOUNDARY = /[\s'"`()<>[\]{},;=|:]/;
const ROOTED_PATH = /^[/\\]/;
const WEB_URL_PATH = /^\/\/[^/\s]+\//;
const WEB_SCHEME_BEFORE = /(?<![A-Za-z0-9+.-])https?:$/i;
const WINDOWS_HOME = /[A-Za-z]:\\Users\\([^\\\s]+)\\/dg;
const ENCODED_HOMES: readonly RegExp[] = [
  /(?<![A-Za-z0-9_-])-(?:Users|home)-([A-Za-z0-9]+)(?=-)/dg,
  /(?<![A-Za-z0-9_-])[A-Za-z]--Users-([A-Za-z0-9]+)(?=-)/dg,
];
const PHONE = /(?<![\w+])\+\d{1,3}(?:[ .-]?\(?\d{1,4}\)?){2,5}(?!\w)/g;
const MIN_PHONE_DIGITS = 8;
const MAX_PHONE_DIGITS = 15;
const MIN_PHONE_GROUPS = 2;
const MAX_PHONE_GROUPS = 5;
const SHORTER_PHONES: readonly RegExp[] = Array.from(
  { length: MAX_PHONE_GROUPS - MIN_PHONE_GROUPS },
  (_, index) => new RegExp(`^\\+\\d{1,3}(?:[ .-]?\\(?\\d{1,4}\\)?){${MAX_PHONE_GROUPS - 1 - index}}(?!\\w)`),
);

const FINDERS: Readonly<Record<PrivacyFlagName, Finder>> = {
  email: emails,
  "home-path": homePaths,
  "internal-host": internalHosts,
  "ip-address": ipAddresses,
  phone: phones,
  token: tokens,
};

export function lineFindings(line: string, mode: PrivacyMode, flag: PrivacyFlagName): Finding[] {
  return FINDERS[flag](line, mode);
}

export function ipv6Runs(text: string): string[] {
  return ipv6Found(text).map((found) => found.text);
}

function ipv6Found(text: string): Found[] {
  return matches(text, HEX_AND_COLONS).filter(({ text: run }) => {
    const colons = run.split(":").length - 1;
    const shaped = run.includes(DOUBLE_COLON) || colons === IPV6_FULL_COLONS;
    return shaped && HEX_GROUP.test(run) && (run.match(DECIMAL_DIGIT)?.length ?? 0) > 0;
  });
}

function emails(line: string, mode: PrivacyMode): Finding[] {
  const authorities = urlAuthorities(line);
  return matches(line, EMAILS)
    .filter((found) => !authorities.some(({ start, end }) => found.start >= start && found.start < end))
    .filter((found) => mode === "import" || !exemptEmail(found))
    .map((found) => finding("email", found));
}

function exemptEmail({ text }: Found): boolean {
  const at = text.indexOf(AT);
  const domain = text.slice(at + 1).toLowerCase();
  return text.slice(0, at) === GIT_USER || domain === OPENSSH_DOMAIN || isReservedDomain(domain);
}

function urlAuthorities(line: string): Found[] {
  return [...line.matchAll(URL_CREDENTIALS)].flatMap((match) => {
    const span = match.indices?.[1];
    return span === undefined ? [] : [{ end: match.index + match[0].length, start: span[0], text: match[0] }];
  });
}

function ipAddresses(line: string): Finding[] {
  const v4 = matches(line, IPV4_ADDRESSES).filter((found) => !isExemptIpv4(found.text));
  const v6 = ipv6Found(line).filter((found) => !isExemptIpv6(found.text.toLowerCase()));
  return [...v4, ...v6].map((found) => finding("ip-address", found));
}

function internalHosts(line: string, mode: PrivacyMode): Finding[] {
  return matches(line, INTERNAL_HOSTS)
    .filter((found) => !isClusterLocal(found.text) && (mode === "import" || isHostShaped(line, found)))
    .map((found) => finding("internal-host", found));
}

function isHostShaped(line: string, { text, start, end }: Found): boolean {
  const labels = text.split(".");
  return (
    labels.length >= MIN_HOST_LABELS ||
    labels.some((label) => DIGIT_OR_HYPHEN.test(label)) ||
    BEFORE_AUTHORITY.test(line.slice(0, start)) ||
    PORT_AFTER.test(line.slice(end))
  );
}

function tokens(line: string): Finding[] {
  return [
    ...SHAPED_TOKENS.flatMap((pattern) => matches(line, pattern)),
    ...groups(line, BEARER, 1).filter((found) => isBearerValue(found.text)),
    ...credentials(line),
    ...named(line),
    ...assigned(line),
    ...stated(line),
    ...spaced(line),
  ].map((found) => finding("token", found));
}

function credentials(line: string): Found[] {
  return [...line.matchAll(URL_CREDENTIALS)].flatMap((match) => {
    const [, , , password = "", host = ""] = match;
    const span = match.indices?.[1];
    if (span === undefined || isPlaceholder(password) || isLoopbackHost(host)) return [];
    return [{ end: span[1], start: span[0], text: match[1] ?? "" }];
  });
}

function named(line: string): Found[] {
  return [...line.matchAll(NAMED)].flatMap((match) => {
    const value = trimmed(spanOf(match, 2));
    if (value === null) return [];
    return isSecretValue(value.text, match[1] ?? "", line, value.start) ? [value] : [];
  });
}

function assigned(line: string): Found[] {
  return [...line.matchAll(ASSIGNED)].flatMap((match) => {
    const whole = spanOf(match, 2);
    if (whole === null) return [];
    const read = ASSIGNED_VALUE.exec(whole.text);
    const span = read?.indices?.[1];
    if (read === null || span === undefined) return [];
    const value = trimmed({ end: whole.start + span[1], start: whole.start + span[0], text: read[1] ?? "" });
    if (value === null || value.text.length < MIN_ASSIGNED_CHARS) return [];
    return isNonValue(value.text, match[1] ?? "", line, value.start) ? [] : [value];
  });
}

function stated(line: string): Found[] {
  return groups(line, STATED, 1).flatMap((found) => {
    const value = trimmed(found);
    return value !== null && isStatedValue(value.text) ? [value] : [];
  });
}

function trimmed(found: Found | null): Found | null {
  if (found === null) return null;
  const text = found.text.replace(VALUE_TRAILER, "");
  return text.length === 0 ? null : { ...found, end: found.start + text.length, text };
}

function spaced(line: string): Found[] {
  return groups(line, SPACED, 2).filter((found) => isKeyLike(found.text));
}

function homePaths(line: string, mode: PrivacyMode): Finding[] {
  const starts = mode === "commit" ? pathStarts(line) : [];
  const unix = [HOME_DIRECTORY, BARE_HOME].flatMap((pattern) =>
    homeMatches(line, pattern).filter(
      (found) => mode === "import" || isHomeDirectory(line, starts[found.start] ?? 0, found.start),
    ),
  );
  const directories = [...unix, ...homeMatches(line, WINDOWS_HOME)];
  const encoded = ENCODED_HOMES.flatMap((pattern) =>
    [...line.matchAll(pattern)].flatMap((match) =>
      isExemptHomeUser(match[1] ?? "") ? [] : [finding("home-path", wholeOf(match))],
    ),
  );
  return [...directories, ...encoded];
}

function homeMatches(line: string, pattern: RegExp): Finding[] {
  return [...line.matchAll(pattern)].flatMap((match) => {
    const user = match.indices?.[1];
    if (user === undefined || isExemptHomeUser(match[1] ?? "")) return [];
    return [{ end: user[1], flag: "home-path" as const, home: true, start: match.index }];
  });
}

function isHomeDirectory(line: string, path: number, start: number): boolean {
  if (!ROOTED_PATH.test(line.slice(path, start + 1))) return false;
  return !(WEB_SCHEME_BEFORE.test(line.slice(0, path)) && WEB_URL_PATH.test(line.slice(path, start + 1)));
}

function pathStarts(line: string): number[] {
  const starts: number[] = [];
  let start = 0;
  for (let index = 0; index < line.length; index++) {
    if (PATH_BOUNDARY.test(line.charAt(index))) start = index + 1;
    starts.push(start);
  }
  return starts;
}

function phones(line: string): Finding[] {
  return matches(line, PHONE).flatMap((found) => {
    const number = phoneDigits(found.text) <= MAX_PHONE_DIGITS ? found : shorterPhone(found);
    return number !== null && phoneDigits(number.text) >= MIN_PHONE_DIGITS ? [finding("phone", number)] : [];
  });
}

function shorterPhone(found: Found): Found | null {
  for (const pattern of SHORTER_PHONES) {
    const text = pattern.exec(found.text)?.[0];
    if (text !== undefined && phoneDigits(text) <= MAX_PHONE_DIGITS) {
      return { end: found.start + text.length, start: found.start, text };
    }
  }
  return null;
}

function phoneDigits(text: string): number {
  return text.match(DECIMAL_DIGIT)?.length ?? 0;
}

function matches(text: string, pattern: RegExp): Found[] {
  return [...text.matchAll(pattern)].map(wholeOf);
}

function groups(text: string, pattern: RegExp, group: number): Found[] {
  return [...text.matchAll(pattern)].flatMap((match) => {
    const found = spanOf(match, group);
    return found === null ? [] : [found];
  });
}

function spanOf(match: RegExpExecArray, group: number): Found | null {
  const span = match.indices?.[group];
  const text = match[group];
  return span === undefined || text === undefined ? null : { end: span[1], start: span[0], text };
}

function wholeOf(match: RegExpExecArray): Found {
  return { end: match.index + match[0].length, start: match.index, text: match[0] };
}

function finding(flag: PrivacyFlagName, { start, end }: Found): Finding {
  return { end, flag, home: false, start };
}
