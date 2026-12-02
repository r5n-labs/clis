import { Exit } from "@r5n/cli-core";
import { API_ENDPOINT } from "../../constants";

const API_URL_VARIABLE = "TYPESAFE_API_URL";

const INVALID_URL_TAG = "InvalidApiUrl";
const EXAMPLE_HINT = `Set ${API_URL_VARIABLE} to an https URL such as https://typesafe.example/v1/systemone, or unset it to use the default endpoint`;
const LOOPBACK_IPV4 = /^127(?:\.\d{1,3}){3}$/;
const LOOPBACK_HOSTS = new Set(["localhost", "[::1]"]);
const UNSAFE_CHARACTERS = /[\s\p{Cc}]/u;
const AUTHORITY = /^[^:/?#]+:\/\/([^/?#]*)/;
const DEFAULT_HREF = new URL(API_ENDPOINT).href;

function invalid(reason: string): Exit {
  return new Exit(`${API_URL_VARIABLE} ${reason}`, EXAMPLE_HINT, 1, { tag: INVALID_URL_TAG });
}

function isLoopback(hostname: string): boolean {
  return LOOPBACK_HOSTS.has(hostname) || LOOPBACK_IPV4.test(hostname);
}

function parse(text: string): URL {
  try {
    return new URL(text);
  } catch {
    throw invalid("must be an absolute URL");
  }
}

export function resolveEndpoint(value: string | undefined): string | undefined {
  const text = value?.trim();
  if (!text) return undefined;
  if (UNSAFE_CHARACTERS.test(text)) throw invalid("must not contain whitespace or control characters");
  const url = parse(text);
  if (url.username || url.password || AUTHORITY.exec(text)?.[1]?.includes("@"))
    throw invalid("must not contain a username or password");
  if (text.includes("#")) throw invalid("must not contain a fragment");
  if (text.includes("?")) throw invalid("must not contain a query string");
  if (url.protocol !== "https:" && url.protocol !== "http:") throw invalid("must use https");
  if (url.protocol === "http:" && !isLoopback(url.hostname))
    throw invalid("must use https unless it targets localhost, 127.0.0.0/8 or ::1");
  return url.href === DEFAULT_HREF ? undefined : url.href;
}
