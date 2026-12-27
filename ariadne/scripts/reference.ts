import { cliQueries } from "./reference-cli";
import { commandQueries } from "./reference-commands";
import { echoQueries } from "./reference-echo";
import { formatQueries } from "./reference-formats";
import { gitQueries } from "./reference-git";
import { guardQueries } from "./reference-guard";
import { journalQueries } from "./reference-journal";
import { type Query, query } from "./reference-kit";
import { lockQueries } from "./reference-locks";
import { markdownQueries } from "./reference-markdown";
import { memoryQueries } from "./reference-memory";
import { noteQueries } from "./reference-note";
import { patternQueries } from "./reference-patterns";
import { privacyQueries } from "./reference-privacy";
import { processQueries } from "./reference-processes";
import { recordQueries } from "./reference-records";
import { searchQueries } from "./reference-search";
import { settingsQueries } from "./reference-settings";
import { storeQueries } from "./reference-store";
import { textQueries } from "./reference-text";
import { valueQueries } from "./reference-values";
import { yamlQueries } from "./reference-yaml";

const queries: Record<string, Query> = {
  ...cliQueries,
  ...commandQueries,
  ...echoQueries,
  ...formatQueries,
  ...gitQueries,
  ...guardQueries,
  ...journalQueries,
  ...lockQueries,
  ...markdownQueries,
  ...memoryQueries,
  ...noteQueries,
  ...patternQueries,
  ...privacyQueries,
  ...processQueries,
  ...recordQueries,
  ...searchQueries,
  ...settingsQueries,
  ...storeQueries,
  ...textQueries,
  ...valueQueries,
  ...yamlQueries,
};
const answer = queries[query];
if (!answer) throw new Error(`Unknown query ${query}, expected one of ${Object.keys(queries).join(", ")}`);
process.stdout.write(await answer(), () => process.exit(0));
