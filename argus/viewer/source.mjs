import { Prism } from "./prism.mjs";

Prism.manual = true;
Prism.languages.godot = {
  section: { pattern: /^\[[^\r\n]+\]$/m, inside: Prism.languages.gdscript },
  ...Prism.languages.gdscript,
};

/** The grammar of Prism for each ending of a file name. */
const LANGUAGES = new Map(
  Object.entries({
    gdscript: "gd",
    godot: "tscn tres godot",
    gettext: "po pot",
    javascript: "js mjs cjs jsonc",
    typescript: "ts mts cts",
    jsx: "jsx",
    tsx: "tsx",
    json: "json",
    yaml: "yaml yml",
    toml: "toml",
    ini: "ini cfg",
    python: "py",
    php: "php",
    ruby: "rb",
    rust: "rs",
    go: "go",
    java: "java",
    kotlin: "kt kts",
    swift: "swift",
    c: "c h",
    cpp: "cpp cc cxx hpp",
    csharp: "cs",
    bash: "sh bash zsh",
    sql: "sql",
    markdown: "md markdown",
    markup: "html htm xml svg",
    css: "css",
    diff: "diff patch",
  }).flatMap(([language, endings]) => endings.split(" ").map((ending) => [ending, language])),
);

export function sourceLanguage(path) {
  return LANGUAGES.get(path.split(".").at(-1).toLowerCase()) ?? "plain";
}

/** The tokens of Prism: a text, an array of tokens, or `{ type, alias, content }`. */
export function sourceTokens(source, language) {
  const grammar = Prism.languages[language];
  return grammar ? Prism.tokenize(source, grammar) : source;
}

/** What the source viewer of a check offers: its source, the two sides of a change, and all it was given. */
export function sourceViews(context, group) {
  const language = sourceLanguage(context.path);
  const change = group === "changes" ? changeOf(context.source) : undefined;
  return [
    {
      id: "primary",
      label: `Primary · ${context.path}`,
      source: context.source,
      language: group === "changes" ? "json" : language,
    },
    ...(change
      ? [
          { id: "before", label: `Before · ${context.path}`, source: change.before, language },
          { id: "after", label: `After · ${context.path}`, source: change.after, language },
          { id: "diff", label: "Diff", source: change.diff, language: "diff" },
        ]
      : []),
    ...context.related.map(({ path, source }) => ({
      id: `related:${path}`,
      label: `Supporting · ${path}`,
      source,
      language: sourceLanguage(path),
    })),
    {
      id: "context",
      label: "Full review context · JSON",
      source: JSON.stringify(context, null, 2),
      language: "json",
    },
  ];
}

function changeOf(source) {
  try {
    const change = JSON.parse(source);
    return [change.before, change.after, change.diff].every((text) => typeof text === "string") ? change : undefined;
  } catch {
    return undefined;
  }
}
