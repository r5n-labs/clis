import { systemClock } from "../../src/services/clock";
import { deliverQueued } from "../../src/services/run-notify/deliver";
import { runPaths } from "../../src/services/run-queue/paths";
import { readConfig } from "../../src/services/store";

const root = process.argv[2] ?? process.cwd();
const paths = await runPaths(root);
const delivery = await deliverQueued({ clock: systemClock, config: readConfig(root), paths, root });
process.stdout.write(`${JSON.stringify(delivery)}\n`);
