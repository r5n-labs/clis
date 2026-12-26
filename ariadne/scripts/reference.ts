import { cliQueries } from "./reference-cli";
import { decisionQueries } from "./reference-decisions";
import { formatQueries } from "./reference-formats";
import { type Query, query } from "./reference-kit";
import { markdownQueries } from "./reference-markdown";
import { patternQueries } from "./reference-patterns";
import { recordQueries } from "./reference-records";
import { shellQueries } from "./reference-shell";
import { textQueries } from "./reference-text";
import { valueQueries } from "./reference-values";
import { yamlQueries } from "./reference-yaml";

const queries: Record<string, Query> = {
  ...cliQueries,
  ...decisionQueries,
  ...formatQueries,
  ...markdownQueries,
  ...patternQueries,
  ...recordQueries,
  ...shellQueries,
  ...textQueries,
  ...valueQueries,
  ...yamlQueries,
};
const answer = queries[query];
if (!answer) throw new Error(`Unknown query ${query}, expected one of ${Object.keys(queries).join(", ")}`);
process.stdout.write(await answer(), () => process.exit(0));
