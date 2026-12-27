import { realpathSync } from "node:fs";
import { inputLines, loadSource, outcome, plain, type Query } from "./reference-kit";

export const spellingQueries: Record<string, Query> = {
  spellings: async () => {
    const { canonicalPath } = await loadSource("services/hooks/projects.ts");
    const { repositoryDirectory } = await loadSource("services/git-locations.ts");
    const asks: Record<string, (path: string) => unknown> = {
      canonical: canonicalPath,
      real: realpathSync,
      repository: repositoryDirectory,
    };
    return plain(inputLines(([name, path]: [string, string]) => outcome(() => asks[name]?.(path))));
  },
};
