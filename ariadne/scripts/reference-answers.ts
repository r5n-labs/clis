import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { checkout, loadSource } from "./reference-kit";

type Entry = { id: string; kind: string; sources: string[]; status: string; text: string };
type Draft = { kind: string; scope: string[]; text: string };
type Origin = { sources: string[] };
type Options = { budget: unknown; guard: <T>(write: () => T) => T };

const WANTED_DIFFERENCE = "packages/ariadne/src/services/knowledge.ts";

/**
 * Gives TypeScript the text that Blood writes on purpose for the answer of a person: the question, then the answer. An
 * entry of the task that holds both already is not written again. The id, the file and everything else of the entry
 * are still those of TypeScript. It loads cli-core, which keeps the functions of clack that it finds then: call
 * `takeQuestions` before it.
 */
export async function answersKeepTheirQuestion(): Promise<void> {
  const { mock } = await import("bun:test");
  const path = join(checkout, WANTED_DIFFERENCE);
  const original = { ...(await import(path)) };
  const { normaliseText } = await loadSource("domain/knowledge.ts");
  const { escapeHidden } = await loadSource("domain/visible-text.ts");
  const { listKnowledge } = await loadSource("services/store.ts");

  const questionOf = (root: string, id: string): string | null => {
    const file = join(root, `.ari/tasks/${id}.json`);
    if (!existsSync(file)) return null;
    const { question, status } = JSON.parse(readFileSync(file, "utf8"));
    return status === "blocked" ? question : null;
  };
  const heldBy = (root: string, id: string, text: string): Entry | undefined => {
    const isSame = (entry: Entry) => normaliseText(entry.text) === normaliseText(text);
    const isOfTask = (entry: Entry) =>
      entry.status === "active" && entry.kind === "decision" && entry.sources.includes(id);
    return listKnowledge(root).find((entry: Entry) => isOfTask(entry) && isSame(entry));
  };
  mock.module(path, () => ({
    ...original,
    createEntry: (root: string, state: string, draft: Draft, origin: Origin, options: Options): Entry => {
      const [id = ""] = origin.sources;
      const question = options.budget === null && draft.kind === "decision" ? questionOf(root, id) : null;
      if (question === null) return original.createEntry(root, state, draft, origin, options);
      const asked = escapeHidden(question.replaceAll("\r\n", "\n")).trim();
      const text = `${asked}\n\nAnswer: ${draft.text}`;
      const held = options.guard(() => heldBy(root, id, text));
      return held ?? original.createEntry(root, state, { ...draft, text }, origin, options);
    },
  }));
}
