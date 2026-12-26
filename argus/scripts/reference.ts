import { cliQueries } from "./reference-cli";
import { configQueries } from "./reference-config";
import { contextQueries } from "./reference-contexts";
import { formatQueries } from "./reference-formats";
import { scriptQueries } from "./reference-gdscript";
import { godotQueries } from "./reference-godot";
import { type Query, query } from "./reference-kit";
import { modelQueries } from "./reference-models";
import { plannerQueries } from "./reference-planner";
import { projectQueries } from "./reference-project";
import { reportQueries } from "./reference-reports";
import { runQueries } from "./reference-run";
import { runnerQueries } from "./reference-runner";
import { stateQueries } from "./reference-state";
import { syntaxQueries } from "./reference-syntax";
import { typescriptQueries } from "./reference-typescript";

const queries: Record<string, Query> = {
  ...cliQueries,
  ...configQueries,
  ...contextQueries,
  ...formatQueries,
  ...modelQueries,
  ...plannerQueries,
  ...projectQueries,
  ...reportQueries,
  ...runQueries,
  ...runnerQueries,
  ...scriptQueries,
  ...godotQueries,
  ...stateQueries,
  ...syntaxQueries,
  ...typescriptQueries,
};
const answer = queries[query];
if (!answer) throw new Error(`Unknown query ${query}, expected one of ${Object.keys(queries).join(", ")}`);
process.stdout.write(await answer(), () => process.exit(0));
