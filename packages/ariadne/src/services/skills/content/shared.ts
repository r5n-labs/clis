export const FENCE = "```";

const PEOPLE_ONLY = [
  "`ari approve`, `ari amend`, `ari resolve` and `ari trust` are for people. Never run them; ask instead.",
  "`ari snapshot restore` is a person's decision when it would replace an approved design: an approval does not survive a changed design.",
];

export function humanOnly(extra: readonly string[] = []): string {
  return ["## What only people do", "", ...[...PEOPLE_ONLY, ...extra].map((line) => `- ${line}`)].join("\n");
}

export function blocks(...parts: readonly (string | readonly string[])[]): string {
  return parts.map((part) => (typeof part === "string" ? part : part.join("\n"))).join("\n\n");
}
