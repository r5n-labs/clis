import { join } from "node:path";

const { ARGUS_REFERENCE_CHECKOUT: checkout = "", ARGUS_REFERENCE_PLAN: given = "" } = process.env;
const REQUESTS = 7;
const TIME = "1970-01-01T00:00:00.000Z";

const load = (path: string) => import(join(checkout, "packages/argus/src/services", path));
const { contexts, items, ...plan } = JSON.parse(given);

const { ProjectScanner } = await load("ProjectScanner.ts");
const { ReviewPlanner } = await load("ReviewPlanner.ts");
const { RequestBatcher } = await load("RequestBatcher.ts");

type Item = { context: number; instructions: string };

Date.prototype.toISOString = () => TIME;
ProjectScanner.prototype.scan = async () => ({ targets: [] });
RequestBatcher.prototype.batches = () => new Array(REQUESTS);
ReviewPlanner.prototype.plan = () => ({
  ...plan,
  items: items.map(({ context, instructions, ...item }: Item) => ({
    ...item,
    context: contexts[context],
    apiQuestion: { instructions },
  })),
});
