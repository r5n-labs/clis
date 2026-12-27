import { cliQueries } from "./reference-cli";
import { commandQueries } from "./reference-commands";
import { formatQueries } from "./reference-formats";
import { gitQueries } from "./reference-git";
import { hookQueries } from "./reference-hooks";
import { journalQueries } from "./reference-journal";
import { type Query, query } from "./reference-kit";
import { lockQueries } from "./reference-locks";
import { managedQueries } from "./reference-managed";
import { markdownQueries } from "./reference-markdown";
import { patternQueries } from "./reference-patterns";
import { processQueries } from "./reference-processes";
import { recordQueries } from "./reference-records";
import { settingsQueries } from "./reference-settings";
import { spellingQueries } from "./reference-spelling";
import { storeQueries } from "./reference-store";
import { textQueries } from "./reference-text";
import { valueQueries } from "./reference-values";
import { yamlQueries } from "./reference-yaml";

const queries: Record<string, Query> = {
  ...cliQueries,
  ...commandQueries,
  ...formatQueries,
  ...gitQueries,
  ...hookQueries,
  ...journalQueries,
  ...lockQueries,
  ...managedQueries,
  ...markdownQueries,
  ...patternQueries,
  ...processQueries,
  ...recordQueries,
  ...settingsQueries,
  ...spellingQueries,
  ...storeQueries,
  ...textQueries,
  ...valueQueries,
  ...yamlQueries,
};
const answer = queries[query];
if (!answer) throw new Error(`Unknown query ${query}, expected one of ${Object.keys(queries).join(", ")}`);
process.stdout.write(await answer(), () => process.exit(0));
