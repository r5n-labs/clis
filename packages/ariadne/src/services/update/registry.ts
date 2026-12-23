import { errorMessage } from "@r5n/cli-core";
import { record, string } from "banditypes";
import { isSemver } from "./version";

export type DistTags = { latest: string; next: string | null };
export type RegistryAnswer = { kind: "ok"; tags: DistTags } | { kind: "failed"; reason: string };

const DIST_TAGS_PATH = "-/package/@r5n%2fariadne/dist-tags";
const USER_AGENT = "ari-update-check";
const TIMEOUT_MS = 3000;
const MAX_BODY_BYTES = 64 * 1024;
const tagsSchema = record(string());

export async function fetchDistTags(registry: string): Promise<RegistryAnswer> {
  try {
    const response = await fetch(new URL(DIST_TAGS_PATH, registry), {
      headers: { "User-Agent": USER_AGENT },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) {
      await response.body?.cancel();
      return failed(`the registry answered HTTP ${response.status}`);
    }
    const body = await cappedText(response);
    return body === null ? failed(`the registry's answer is larger than ${MAX_BODY_BYTES} bytes`) : parseTags(body);
  } catch (error) {
    return failed(`the registry could not be reached (${errorMessage(error)})`);
  }
}

function parseTags(body: string): RegistryAnswer {
  let tags: Record<string, string>;
  try {
    tags = tagsSchema(JSON.parse(body));
  } catch {
    return failed("the registry's answer is not a JSON object of version strings");
  }
  const { latest, next } = tags;
  if (latest === undefined || !isSemver(latest)) return failed("the registry's answer names no valid latest version");
  return { kind: "ok", tags: { latest, next: next !== undefined && isSemver(next) ? next : null } };
}

async function cappedText(response: Response): Promise<string | null> {
  const reader = response.body?.getReader();
  if (reader === undefined) return "";
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
    size += chunk.value.byteLength;
    if (size > MAX_BODY_BYTES) {
      await reader.cancel();
      return null;
    }
    chunks.push(chunk.value);
  }
  return new TextDecoder().decode(Buffer.concat(chunks));
}

function failed(reason: string): RegistryAnswer {
  return { kind: "failed", reason };
}
