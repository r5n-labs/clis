import { joinFrontMatter, splitFrontMatter, yamlList, yamlString } from "./front-matter";
import type { KnowledgeEntry, KnowledgeKind, KnowledgeStatus } from "./types";
import {
  readEnum,
  readGlobList,
  readNullableString,
  readObject,
  readOptionalYaml,
  readRequired,
  readString,
  readStringList,
  ValidationError,
  withValidation,
} from "./validate";

export const KNOWLEDGE_KINDS: readonly KnowledgeKind[] = ["fact", "decision", "constraint", "pattern", "gotcha"];

const KNOWLEDGE_STATUSES: readonly KnowledgeStatus[] = ["active", "archived"];
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const WHITE_SPACE = /\s+/g;
const ENTRY_KEYS = ["kind", "scope", "sources", "status", "supersedes", "supersededBy", "created"];

export function parseEntry(
  id: string,
  text: string,
  hint = `Restore .ari/knowledge/${id}.md from git`,
): KnowledgeEntry {
  return withValidation(`knowledge entry "${id}"`, hint, () => readEntry(id, text));
}

export function serialiseEntry(entry: KnowledgeEntry): string {
  const fields = [
    `kind: ${yamlString(entry.kind)}`,
    `scope: ${yamlList(entry.scope)}`,
    `sources: ${yamlList(entry.sources)}`,
    `status: ${yamlString(entry.status)}`,
    `supersedes: ${yamlList(entry.supersedes)}`,
    `supersededBy: ${entry.supersededBy === null ? "null" : yamlString(entry.supersededBy)}`,
    `created: ${yamlString(entry.created)}`,
  ];
  return joinFrontMatter(fields, `${entry.text.trim()}\n`);
}

export function normaliseText(text: string): string {
  return text.normalize("NFC").toLowerCase().replace(WHITE_SPACE, " ").trim();
}

function readEntry(id: string, text: string): KnowledgeEntry {
  const { body, data } = splitFrontMatter(text);
  const raw = readObject(data, "front matter", ENTRY_KEYS);
  const created = readRequired(raw.created, "created", readString);
  if (!DATE_PATTERN.test(created)) throw new ValidationError(`created must be a YYYY-MM-DD date, got "${created}"`);
  const entryText = body.trim();
  if (entryText.length === 0) throw new ValidationError("the entry text is empty");
  return {
    created,
    id,
    kind: readRequired(raw.kind, "kind", (value, path) => readEnum(KNOWLEDGE_KINDS, value, path)),
    scope: readOptionalYaml(raw.scope, [], (value) => readGlobList(value, "scope")),
    sources: readOptionalYaml(raw.sources, [], (value) => readStringList(value, "sources")),
    status: readOptionalYaml(raw.status, "active", (value) => readEnum(KNOWLEDGE_STATUSES, value, "status")),
    supersededBy: readOptionalYaml(raw.supersededBy, null, (value) => readNullableString(value, "supersededBy")),
    supersedes: readOptionalYaml(raw.supersedes, [], (value) => readStringList(value, "supersedes")),
    text: entryText,
  };
}
