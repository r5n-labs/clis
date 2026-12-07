import { join } from "node:path";
import { splitFrontMatter } from "../../domain/front-matter";
import { SKILLS } from "../skills/registry";
import { escapedText } from "./escape";
import { readInside } from "./inside";

type Kind = {
  pattern: RegExp;
  plainKeys: readonly string[];
  plainLabel: string;
  runsOnLoad: boolean;
  bundled: boolean;
};

const COMMAND_ON_LOAD = /```!|(?<![\w`])!`/;
const KINDS: readonly Kind[] = [
  {
    bundled: true,
    pattern: /^\.(?:claude|agents)\/skills\/([^/]+)\/SKILL\.md$/,
    plainKeys: ["name", "description"],
    plainLabel: "name and description",
    runsOnLoad: true,
  },
  {
    bundled: false,
    pattern: /^\.claude\/commands\/.+\.md$/,
    plainKeys: ["name", "description", "argument-hint"],
    plainLabel: "name, description and argument-hint",
    runsOnLoad: true,
  },
  {
    bundled: false,
    pattern: /^\.claude\/agents\/[^/]+\.md$/,
    plainKeys: ["name", "description", "tools", "model", "color"],
    plainLabel: "name, description, tools, model and color",
    runsOnLoad: false,
  },
];

export function skillNotes(root: string, path: string): string[] {
  const kind = KINDS.find(({ pattern }) => pattern.test(path));
  if (kind === undefined) return [];
  const reading = readInside(root, join(root, path));
  if (reading.state !== "text") return [];
  const { text } = reading;
  const shown = escapedText(path);
  const name = kind.bundled ? kind.pattern.exec(path)?.[1] : undefined;
  const bundled = SKILLS.find((skill) => skill.name === name);
  if (bundled?.text === text) return [];
  return [
    ...(bundled === undefined ? [] : [`${shown} differs from the ${bundled.name} skill that ari installs`]),
    ...frontMatterNotes(shown, text, kind),
    ...(kind.runsOnLoad && COMMAND_ON_LOAD.test(text)
      ? [`${shown} runs a command as it loads (a !\` command or a \`\`\`! block)`]
      : []),
  ];
}

function frontMatterNotes(shown: string, text: string, { plainKeys, plainLabel }: Kind): string[] {
  try {
    const { data } = splitFrontMatter(text);
    const keys = typeof data === "object" && data !== null ? Object.keys(data) : [];
    const extra = keys.filter((key) => !plainKeys.includes(key)).map(escapedText);
    return extra.length === 0
      ? []
      : [
          `${shown} has front matter keys beyond ${plainLabel}: ${extra.join(", ")}; Claude Code may act on them without asking`,
        ];
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return [`${shown} has front matter that does not parse (${escapedText(reason)}), so ari cannot say what it sets`];
  }
}
