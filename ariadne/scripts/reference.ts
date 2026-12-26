import { cliQueries } from "./reference-cli";
import { type Query, query } from "./reference-kit";
import { patternQueries } from "./reference-patterns";
import { textQueries } from "./reference-text";

const queries: Record<string, Query> = { ...cliQueries, ...patternQueries, ...textQueries };
const answer = queries[query];
if (!answer) throw new Error(`Unknown query ${query}, expected one of ${Object.keys(queries).join(", ")}`);
process.stdout.write(await answer(), () => process.exit(0));
