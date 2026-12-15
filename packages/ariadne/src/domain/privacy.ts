export type PrivacyFlagName = "email" | "ip-address" | "internal-host" | "token" | "home-path";
export type PrivacyFlag = { flag: PrivacyFlagName; line: number };

const FLAG_ORDER: readonly PrivacyFlagName[] = ["email", "ip-address", "internal-host", "token", "home-path"];
const DESCRIPTIONS: Readonly<Record<PrivacyFlagName, string>> = {
  email: "an e-mail address",
  "home-path": "a home directory path",
  "internal-host": "an internal host name",
  "ip-address": "an IP address",
  token: "a token or secret",
};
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
export const EMAIL_PATTERN = /(?<![A-Za-z0-9._%+-])[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/;
const INTERNAL_SUFFIXES = INTERNAL_HOST_SUFFIXES.map((suffix) => suffix.replaceAll(".", "\\."));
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
const SECRET_KEYWORDS = ["token", "secret", "password", "passwd", "api_key", "apikey"];
const PATTERNS: Readonly<Record<Exclude<PrivacyFlagName, "ip-address">, readonly RegExp[]>> = {
  email: [EMAIL_PATTERN],
  "home-path": [
    /\/(?:Users|home)\/[^/\s]+\//,
    /[A-Za-z]:\\Users\\[^\\\s]+\\/,
    /(?<![A-Za-z0-9_-])-(?:Users|home)-[A-Za-z0-9]+-/,
    /(?<![A-Za-z0-9_-])[A-Za-z]--Users-[A-Za-z0-9]+-/,
  ],
  "internal-host": [
    new RegExp(
      `(?<![A-Za-z0-9.-])(?:[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?\\.)+(?:${INTERNAL_SUFFIXES.join("|")})(?![A-Za-z0-9-]|\\.[A-Za-z0-9])`,
      "i",
    ),
  ],
  token: [
    new RegExp(`(?:${TOKEN_PREFIXES.join("|")})[A-Za-z0-9_-]{20,}`),
    /AKIA[A-Z0-9]{16}/,
    /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
    /eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/,
    /Bearer\s+[A-Za-z0-9_-]{20,}/,
    new RegExp(`(?:${SECRET_KEYWORDS.join("|")})[ \\t]*[=:][ \\t]*\\S{8,}`, "i"),
  ],
};
export const IPV4_PATTERN = new RegExp(`(?<![\\d.])(?:${OCTET}\\.){3}${OCTET}(?!\\d|\\.\\d)`);
const HEX_AND_COLONS = /(?<![0-9A-Fa-f:])[0-9A-Fa-f:]+(?![0-9A-Fa-f:])/g;
const DOUBLE_COLON = "::";
const IPV6_FULL_COLONS = 7;
const HEX_GROUP = /(?:^|:)[0-9A-Fa-f]{3,4}(?=:|$)/;
const DECIMAL_DIGIT = /\d/;

export function scanPrivacy(text: string): PrivacyFlag[] {
  return text
    .split("\n")
    .flatMap((line, index) =>
      FLAG_ORDER.filter((flag) => lineHas(flag, line)).map((flag) => ({ flag, line: index + 1 })),
    );
}

export function describeFlag(flag: PrivacyFlagName): string {
  return DESCRIPTIONS[flag];
}

function lineHas(flag: PrivacyFlagName, line: string): boolean {
  if (flag === "ip-address") return IPV4_PATTERN.test(line) || hasIpv6(line);
  return PATTERNS[flag].some((pattern) => pattern.test(line));
}

function hasIpv6(line: string): boolean {
  return ipv6Runs(line).length > 0;
}

export function ipv6Runs(text: string): string[] {
  return [...text.matchAll(HEX_AND_COLONS)]
    .map(([run]) => run)
    .filter((run) => {
      const colons = run.split(":").length - 1;
      const shaped = run.includes(DOUBLE_COLON) || colons === IPV6_FULL_COLONS;
      return shaped && HEX_GROUP.test(run) && DECIMAL_DIGIT.test(run);
    });
}
