import { inputLines, loadSource, type Query } from "./reference-kit";

const quote = () => loadSource("domain/quote.ts");

export const markdownQueries: Record<string, Query> = {
  "line-diffs": async () => {
    const { diffLines } = await loadSource("domain/line-diff.ts");
    return inputLines(([before, after]: [string, string]) => JSON.stringify(diffLines(before, after)));
  },
  "markdown-sections": async () => {
    const { headingKey, readSections } = await loadSource("domain/markdown-sections.ts");
    return inputLines((text: string) => {
      const { sections, unclosedComment } = readSections(text);
      const shown = sections.map((section: Record<string, unknown>) => {
        const { body, heading, key, line, prose } = section;
        return [heading, key, line, body, prose];
      });
      return JSON.stringify([headingKey(text), unclosedComment, shown]);
    });
  },
  "quote-texts": async () => {
    const q = await quote();
    const { escapeHidden } = await loadSource("domain/visible-text.ts");
    const { estimateTokens } = await loadSource("domain/tokens.ts");
    const { normaliseLineEndings } = await loadSource("domain/front-matter.ts");
    return inputLines((text: string) =>
      JSON.stringify([
        q.code(text),
        q.fenced(text),
        q.indent(text),
        q.hasLineBreak(text),
        q.hasLineBreakOrControl(text),
        q.asLines(text),
        q.oneLine(text),
        q.fencedBlock(text, q.NESTED_MARGIN),
        q.quoted(text),
        q.itemStart(text),
        q.itemText(text, "note", q.NESTED_MARGIN),
        q.withoutLocalIds(text),
        q.entryMarks({ id: text, sources: ["x", text] }),
        escapeHidden(text),
        estimateTokens(text),
        normaliseLineEndings(text),
      ]),
    );
  },
};
