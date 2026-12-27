import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { distinct, hookedPatterns, literalPatterns, type Pattern } from "./pattern-list";
import { random } from "./pattern-texts";
import { privacyTexts } from "./privacy-texts";
import { inputLines, inputs, loadSource, type Query, sourceRoot } from "./reference-kit";

type Flag = { flag: string; line: number };

const SOURCES = ["domain/privacy.ts", "domain/privacy-rules.ts", "domain/privacy-values.ts"];
const KEY_SHARE = 5;
const DIGEST_LENGTH = 8;

const privacy = () => loadSource("domain/privacy.ts");
const hex = (text: string) => Buffer.from(text).toString("hex");
const digest = (text: string) => createHash("sha256").update(text).digest("hex").slice(0, DIGEST_LENGTH);
const shown = (flags: readonly Flag[]) => flags.map(({ flag, line }) => `${line}:${flag}`).join(",") || "-";

type Answers = { digested: (text: string) => string; readable: (text: string) => string };

async function answers(): Promise<Answers> {
  const { redactPrivate, scanPrivacy } = await privacy();
  const flags = (text: string) => `${shown(scanPrivacy(text, "import"))} ${shown(scanPrivacy(text, "commit"))}`;
  return {
    digested: (text) => `${flags(text)} ${digest(redactPrivate(text))}`,
    readable: (text) => {
      const redacted = redactPrivate(text);
      return `${flags(text)} ${redacted === text ? "=" : JSON.stringify(redacted)}`;
    },
  };
}

async function guardPatterns(): Promise<Pattern[]> {
  const built = await hookedPatterns(async () => {
    await privacy();
  });
  const written = SOURCES.flatMap((path) => literalPatterns(readFileSync(join(sourceRoot, path), "utf8")));
  return distinct([...written, ...built]);
}

export const privacyQueries: Record<string, Query> = {
  "privacy-cases": async () => inputLines((await answers()).readable),
  "privacy-made": async () => {
    const texts = privacyTexts(random(Number(inputs[0])), await guardPatterns());
    const { digested } = await answers();
    return Array.from({ length: Number(inputs[1]) }, (_, index) => {
      const text = index % KEY_SHARE === 0 ? texts.key() : texts.line();
      return `${hex(text)} ${digested(text)}`;
    }).join("\n");
  },
  "privacy-texts": async () => inputLines((await answers()).digested),
  "privacy-words": async () => {
    const { describeFlag, scanPrivacy } = await privacy();
    const all = ["a@acme.io 8.8.8.8 db7.corp password=ab12cd34ef /home/alice +48 600 100 200"];
    return scanPrivacy(all.join("\n"), "commit")
      .map(({ flag }: Flag) => `${flag} ${describeFlag(flag)}`)
      .join("\n");
  },
};
