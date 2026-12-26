import { cliQueries } from "./reference-cli";
import { configQueries } from "./reference-config";
import { type Query, query } from "./reference-kit";
import { modelQueries } from "./reference-models";
import { projectQueries } from "./reference-project";
import { reportQueries } from "./reference-reports";
import { stateQueries } from "./reference-state";
import { syntaxQueries } from "./reference-syntax";
import { typescriptQueries } from "./reference-typescript";

const queries: Record<string, Query> = {
  ...cliQueries,
  ...configQueries,
  ...modelQueries,
  ...projectQueries,
  ...reportQueries,
  ...stateQueries,
  ...syntaxQueries,
  ...typescriptQueries,
};
const answer = queries[query];
if (!answer) throw new Error(`Unknown query ${query}, expected one of ${Object.keys(queries).join(", ")}`);
process.stdout.write(await answer(), () => process.exit(0));
