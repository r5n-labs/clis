import { eachCase, failure, input, inputFile, inputs, loadSource, outcome, plain, type Query } from "./reference-kit";

type Change = { path: string; before?: { source: string; mode: string }; after?: { source: string; mode: string } };

const files = () => loadSource("services/project-files.ts");
const git = () => loadSource("services/git-snapshot.ts");
const bits = (answers: boolean[]) => answers.map(Number).join("");
const loaded = async (index: number) => (await loadSource("config/loader.ts")).loadConfig(inputs[index]);

async function answered(run: () => Promise<unknown>): Promise<string> {
  try {
    return plain(JSON.stringify(await run()));
  } catch (error) {
    return failure(error);
  }
}

export const projectQueries: Record<string, Query> = {
  globs: async () => {
    const { matches } = await files();
    const { patterns, paths, pairs } = inputFile(0);
    const table = patterns.map((pattern: string) => bits(paths.map((path: string) => matches(path, [pattern]))));
    return [...table, bits(pairs.map(([pattern, path]: [string, string]) => matches(path, [pattern])))].join("\n");
  },
  exclusions: async () => {
    const { isExcluded } = await files();
    const paths = input(1);
    return input(0)
      .map((patterns: string[]) => bits(paths.map((path: string) => isExcluded(path, patterns))))
      .join("\n");
  },
  names: () => JSON.stringify(inputFile(0).sort((a: string, b: string) => a.localeCompare(b))),
  "project-paths": async () => {
    const { projectPaths } = await files();
    return eachCase(input(1), (exclude: string[]) => [...projectPaths(inputs[0], exclude)]);
  },
  "project-files": async () => {
    const { hashProjectText, readProjectFile } = await files();
    const paths = input(1);
    return `${eachCase(paths, (path) => readProjectFile(inputs[0], path))}\n${eachCase(paths, (path) => hashProjectText(inputs[0], path) ?? null)}`;
  },
  "captured-files": async () => {
    const { ReviewSnapshotStore } = await loadSource("verification/ReviewSnapshotStore.ts");
    const config = await loaded(0);
    return outcome(() => new ReviewSnapshotStore(config).captureFiles());
  },
  "git-snapshot": async () => {
    const { captureGitSnapshot } = await git();
    return answered(async () => {
      const said = await captureGitSnapshot(inputs[0], inputs[1]);
      const lists = { changed: said.changed, untracked: said.untracked, skipWorktree: said.skipWorktree };
      const sorted = Object.fromEntries(Object.entries(lists).map(([name, held]) => [name, [...held].sort()]));
      return { ...said, tracked: [...said.tracked].sort(([a], [b]) => (a < b ? -1 : 1)), ...sorted };
    });
  },
  "git-blobs": async () => {
    const { readBlobs } = await git();
    return answered(async () => [...(await readBlobs(inputs[0], input(1)))]);
  },
  "change-diffs": async () => {
    const { changeDiffs } = await loadSource("contexts/change-diff.ts");
    return answered(() => changeDiffs(inputFile(0) as Change[]));
  },
  changes: async () => {
    const { createAnalysis } = await loadSource("composition/analysis.ts");
    const { collectChanges } = await loadSource("contexts/ChangeContextBuilder.ts");
    const { ProjectScanner } = await loadSource("services/ProjectScanner.ts");
    return answered(async () => {
      const config = await loaded(0);
      const project = await new ProjectScanner(createAnalysis()).scan(config, inputs[1]);
      const targets = await collectChanges(config, project);
      const changed = targets.map(({ path, source, endLine }: Record<string, unknown>) => [path, source, endLine]);
      return { files: [...project.fileModes], changed };
    });
  },
  "verification-imports": async () => {
    const { parseVerificationImport } = await loadSource("verification/schema.ts");
    return eachCase(input(0), (text: string) => parseVerificationImport(JSON.parse(text)));
  },
  submissions: async () => {
    const { parseSubmission } = await loadSource("verification/submission.ts");
    return eachCase(input(0), (text: string) => parseSubmission(JSON.parse(text)));
  },
  "verdict-template": async () => {
    const { verdictTemplate } = await loadSource("verification/template.ts");
    return JSON.stringify(verdictTemplate(inputs[0], input(1)), null, 2);
  },
  "saved-verdicts": async () => {
    const { VerificationStore } = await loadSource("verification/VerificationStore.ts");
    const store = new VerificationStore(inputs[0] ?? "", inputs[1] ?? "");
    return eachCase(input(2), (reviewId: string) => {
      const report = { results: [{ reviewId, verification: null }] };
      store.apply(report as never);
      return report.results[0]?.verification;
    });
  },
};
