export type PlistValue = boolean | number | string | readonly string[] | { readonly [key: string]: string };

export type PlistDict = { readonly [key: string]: PlistValue };

export class PlistValueError extends Error {
  readonly _tag = "PlistValueError";

  constructor(readonly key: string) {
    super(`The launchd property ${key} holds a control character or a value a property list cannot carry`);
    this.name = "PlistValueError";
  }
}

const HEADER = [
  '<?xml version="1.0" encoding="UTF-8"?>',
  '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
  '<plist version="1.0">',
];
const INDENT = "  ";
const CONTROL_CHARACTERS = /\p{Cc}/u;
const XML_ESCAPES: Record<string, string> = { '"': "&quot;", "&": "&amp;", "'": "&apos;", "<": "&lt;", ">": "&gt;" };

export function renderPlist(dict: PlistDict): string {
  return [...HEADER, ...dictLines(dict, "", ""), "</plist>", ""].join("\n");
}

function dictLines(dict: PlistDict | { readonly [key: string]: string }, indent: string, path: string): string[] {
  const inner = `${indent}${INDENT}`;
  const lines = [`${indent}<dict>`];
  for (const [key, value] of Object.entries(dict)) {
    const name = path ? `${path}.${key}` : key;
    lines.push(`${inner}<key>${text(key, name)}</key>`, ...valueLines(value, inner, name));
  }
  lines.push(`${indent}</dict>`);
  return lines;
}

function valueLines(value: PlistValue, indent: string, key: string): string[] {
  if (typeof value === "boolean") return [`${indent}<${value}/>`];
  if (typeof value === "number") {
    if (!Number.isSafeInteger(value)) throw new PlistValueError(key);
    return [`${indent}<integer>${value}</integer>`];
  }
  if (typeof value === "string") return [`${indent}<string>${text(value, key)}</string>`];
  if (Array.isArray(value)) {
    return [
      `${indent}<array>`,
      ...value.map((item: string) => `${indent}${INDENT}<string>${text(item, key)}</string>`),
      `${indent}</array>`,
    ];
  }
  return dictLines(value as { readonly [key: string]: string }, indent, key);
}

function text(value: string, key: string): string {
  if (CONTROL_CHARACTERS.test(value)) throw new PlistValueError(key);
  return value.replace(/["&'<>]/g, (character) => XML_ESCAPES[character] as string);
}
