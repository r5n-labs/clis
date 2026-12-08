import { array, fail, object, string } from "banditypes";
import { withJsonMode } from "../runtime";
import { attempt, attemptAsync } from "../util/errors";
import { sanitiseLine } from "../util/sanitise";
import type { CliRuntime, Suggestion } from "./types";

const SUGGEST_BUDGET_MS = 150;
const MAX_SUGGESTIONS = 3;
const EXPIRED = Symbol("expired");

const line = () => string().map(sanitiseLine);
const suggestionList = array(object({ command: line().map((text) => (text === "" ? fail() : text)), reason: line() }));

export type Suggestions = { suggestions: Suggestion[]; abandoned: boolean };

export async function collectSuggestions<TConfig extends object>(cli: CliRuntime<TConfig>): Promise<Suggestions> {
  const { suggest } = cli;
  if (!suggest) return { abandoned: false, suggestions: [] };

  let timer: ReturnType<typeof setTimeout> | undefined;
  const expired = new Promise<typeof EXPIRED>((resolve) => {
    timer = setTimeout(resolve, SUGGEST_BUDGET_MS, EXPIRED);
  });
  const run = async () => suggest({ cli: cli.info, config: cli.config, cwd: process.cwd() });
  const value = await withJsonMode(true, () => Promise.race([attemptAsync(run), expired]));
  clearTimeout(timer);
  if (value === EXPIRED) return { abandoned: true, suggestions: [] };
  return { abandoned: false, suggestions: (attempt(() => suggestionList(value)) ?? []).slice(0, MAX_SUGGESTIONS) };
}
