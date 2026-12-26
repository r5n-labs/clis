import { configQueries } from "./reference-config";
import { type Query, query } from "./reference-kit";
import { modelQueries } from "./reference-models";
import { projectQueries } from "./reference-project";
import { runnerQueries } from "./reference-runner";
import { stateQueries } from "./reference-state";
import { syntaxQueries } from "./reference-syntax";

const queries: Record<string, Query> = {
  ...configQueries,
  ...modelQueries,
  ...projectQueries,
  ...runnerQueries,
  ...stateQueries,
  ...syntaxQueries,
};
const answer = queries[query];
if (!answer) throw new Error(`Unknown query ${query}, expected one of ${Object.keys(queries).join(", ")}`);
process.stdout.write(await answer(), () => process.exit(0));
