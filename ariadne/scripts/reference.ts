import { cliQueries } from "./reference-cli";
import { formatQueries } from "./reference-formats";
import { gateQueries } from "./reference-gates";
import { gitQueries } from "./reference-git";
import { type Query, query } from "./reference-kit";
import { lockQueries } from "./reference-locks";
import { markdownQueries } from "./reference-markdown";
import { patternQueries } from "./reference-patterns";
import { processQueries } from "./reference-processes";
import { recordQueries } from "./reference-records";
import { storeQueries } from "./reference-store";
import { textQueries } from "./reference-text";
import { valueQueries } from "./reference-values";
import { workflowQueries } from "./reference-workflow";
import { yamlQueries } from "./reference-yaml";

const queries: Record<string, Query> = {
  ...cliQueries,
  ...formatQueries,
  ...gateQueries,
  ...gitQueries,
  ...lockQueries,
  ...markdownQueries,
  ...patternQueries,
  ...processQueries,
  ...recordQueries,
  ...storeQueries,
  ...textQueries,
  ...valueQueries,
  ...workflowQueries,
  ...yamlQueries,
};
const answer = queries[query];
if (!answer) throw new Error(`Unknown query ${query}, expected one of ${Object.keys(queries).join(", ")}`);
process.stdout.write(await answer(), () => process.exit(0));
