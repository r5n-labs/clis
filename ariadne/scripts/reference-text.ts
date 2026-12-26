import { createHash } from "node:crypto";
import { inputFile, type Query } from "./reference-kit";

type Change = (text: string) => string;

const BLOCK = 0x1000;
const CODE_POINTS = 0x110000;
const FIRST_SURROGATE = 0xd800;
const LAST_SURROGATE = 0xdfff;
const HEX_RADIX = 16;
const DIGEST_LENGTH = 16;
const LONE_LEAD = /[\ud800-\udbff]$/;
const LONE_TRAIL = /^[\udc00-\udfff]/;

const letterChanges: Record<string, Change> = {
  lower: (text) => text.toLowerCase(),
  trim: (text) => `${text}x${text}`.trim(),
  trimEnd: (text) => `${text}x${text}`.trimEnd(),
  upper: (text) => text.toUpperCase(),
};
const normalForms: Record<string, Change> = {
  nfc: (text) => text.normalize("NFC"),
  nfd: (text) => text.normalize("NFD"),
  nfkc: (text) => text.normalize("NFKC"),
  nfkd: (text) => text.normalize("NFKD"),
};
const allChanges = { ...letterChanges, ...normalForms };

const shown = (text: string) =>
  [...text].map((character) => (character.codePointAt(0) ?? 0).toString(HEX_RADIX)).join(" ");
const read = (line: string) =>
  line === "" ? "" : String.fromCodePoint(...line.split(" ").map((code) => Number.parseInt(code, HEX_RADIX)));
const givenTexts = () => inputFile(0).split("\n").map(read);

function blocks(changes: Record<string, Change>): string {
  const lines: string[] = [];
  for (const [name, change] of Object.entries(changes)) {
    for (let start = 0; start < CODE_POINTS; start += BLOCK) {
      const results: string[] = [];
      for (let code = start; code < start + BLOCK; code += 1) {
        if (code >= FIRST_SURROGATE && code <= LAST_SURROGATE) continue;
        results.push(shown(change(String.fromCodePoint(code))));
      }
      const digest = createHash("sha256").update(results.join("\n")).digest("hex").slice(0, DIGEST_LENGTH);
      lines.push(`${name} ${start.toString(HEX_RADIX)} ${digest}`);
    }
  }
  return lines.join("\n");
}

function changed(text: string): string {
  return Object.values(allChanges)
    .map((change) => shown(change(text)))
    .join(" | ");
}

function cuts(text: string): string {
  return Array.from({ length: text.length + 1 }, (_, units) => {
    const start = text.slice(0, units).replace(LONE_LEAD, "");
    const end = text.slice(text.length - units).replace(LONE_TRAIL, "");
    return `${shown(start)}/${shown(end)}`;
  }).join(", ");
}

export const textQueries: Record<string, Query> = {
  "text-code-points": () => blocks(letterChanges),
  "text-cuts": () => givenTexts().map(cuts).join("\n"),
  "text-normal-points": () => blocks(normalForms),
  "text-order": () => givenTexts().sort().map(shown).join("\n"),
  "text-sequences": () => givenTexts().map(changed).join("\n"),
};
