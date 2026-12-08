import { Exit, FAILURE_EXIT_CODE } from "@r5n/cli-core";

const INVALID_URL_TAG = "InvalidApiUrl";
const LOOPBACK_IPV4 = /^127(?:\.\d{1,3}){3}$/;
const LOOPBACK_HOSTS = new Set(["localhost", "[::1]"]);
const UNSAFE_CHARACTERS = /[\s\p{Cc}]/u;
const AUTHORITY = /^[^:/?#]+:\/\/([^/?#]*)/;
const DEFAULT_ENDPOINT_EXAMPLE = "https://typesafe.example/v1/systemone";
const SELF_HOSTED_EXAMPLE = "https://clef.example/v1/systemone";

function exampleHint(variable: string, defaultUrl?: string): string {
  return defaultUrl === undefined
    ? `Set ${variable} to an https URL such as ${SELF_HOSTED_EXAMPLE}, or unset it to send the model to Cloudflare Workers AI`
    : `Set ${variable} to an https URL such as ${DEFAULT_ENDPOINT_EXAMPLE}, or unset it to use the default endpoint`;
}

function isLoopback(hostname: string): boolean {
  return LOOPBACK_HOSTS.has(hostname) || LOOPBACK_IPV4.test(hostname);
}

function parse(text: string, invalid: (reason: string) => Exit): URL {
  try {
    return new URL(text);
  } catch {
    throw invalid("must be an absolute URL");
  }
}

export function resolveEndpoint(variable: string, value: string | undefined, defaultUrl?: string): string | undefined {
  const text = value?.trim();
  if (!text) return undefined;
  const invalid = (reason: string): Exit =>
    new Exit(`${variable} ${reason}`, exampleHint(variable, defaultUrl), FAILURE_EXIT_CODE, { tag: INVALID_URL_TAG });
  if (UNSAFE_CHARACTERS.test(text)) throw invalid("must not contain whitespace or control characters");
  const url = parse(text, invalid);
  if (url.username || url.password || AUTHORITY.exec(text)?.[1]?.includes("@"))
    throw invalid("must not contain a username or password");
  if (text.includes("#")) throw invalid("must not contain a fragment");
  if (text.includes("?")) throw invalid("must not contain a query string");
  if (url.protocol !== "https:" && url.protocol !== "http:") throw invalid("must use https");
  if (url.protocol === "http:" && !isLoopback(url.hostname))
    throw invalid("must use https unless it targets localhost, 127.0.0.0/8 or ::1");
  return defaultUrl !== undefined && url.href === new URL(defaultUrl).href ? undefined : url.href;
}
