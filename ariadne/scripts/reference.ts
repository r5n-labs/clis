import { cliQueries } from "./reference-cli";
import { echoQueries } from "./reference-echo";
import { formatQueries } from "./reference-formats";
import { type Query, query } from "./reference-kit";
import { markdownQueries } from "./reference-markdown";
import { patternQueries } from "./reference-patterns";
import { privacyQueries } from "./reference-privacy";
import { recordQueries } from "./reference-records";
import { textQueries } from "./reference-text";
import { valueQueries } from "./reference-values";
import { yamlQueries } from "./reference-yaml";

const queries: Record<string, Query> = {
  ...cliQueries,
  ...formatQueries,
  ...markdownQueries,
  ...echoQueries,
  ...patternQueries,
  ...privacyQueries,
  ...recordQueries,
  ...textQueries,
  ...valueQueries,
  ...yamlQueries,
};
const answer = queries[query];
if (!answer) throw new Error(`Unknown query ${query}, expected one of ${Object.keys(queries).join(", ")}`);
process.stdout.write(await answer(), () => process.exit(0));
