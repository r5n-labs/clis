import { configQueries } from "./reference-config";
import { type Query, query } from "./reference-kit";
import { stateQueries } from "./reference-state";

const queries: Record<string, Query> = { ...configQueries, ...stateQueries };
const answer = queries[query];
if (!answer) throw new Error(`Unknown query ${query}, expected one of ${Object.keys(queries).join(", ")}`);
process.stdout.write(await answer(), () => process.exit(0));
