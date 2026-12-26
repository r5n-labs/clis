import { cliQueries } from "./reference-cli";
import { type Query, query } from "./reference-kit";
import { textQueries } from "./reference-text";

const queries: Record<string, Query> = { ...cliQueries, ...textQueries };
const answer = queries[query];
if (!answer) throw new Error(`Unknown query ${query}, expected one of ${Object.keys(queries).join(", ")}`);
process.stdout.write(await answer(), () => process.exit(0));
