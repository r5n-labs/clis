import { configQueries } from "./reference-config";
import { type Query, query } from "./reference-kit";
import { projectQueries } from "./reference-project";
import { reportQueries } from "./reference-reports";
import { stateQueries } from "./reference-state";
import { syntaxQueries } from "./reference-syntax";

const queries: Record<string, Query> = {
  ...configQueries,
  ...projectQueries,
  ...reportQueries,
  ...stateQueries,
  ...syntaxQueries,
};
const answer = queries[query];
if (!answer) throw new Error(`Unknown query ${query}, expected one of ${Object.keys(queries).join(", ")}`);
process.stdout.write(await answer(), () => process.exit(0));
