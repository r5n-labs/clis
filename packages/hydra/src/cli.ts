import { color, log, renderFailure } from "@r5n/cli-core";
import { configFailure, loadConfig } from "./config/load";
import { HOME_ENV, HOME_FLAG, resolveHome } from "./home";
import { createHydraCli } from "./hydra-cli";
import { movedCommandFailure } from "./legacy/deprecation";
import { ignoredWorkingDirectoryHome, requestedCommand, requestKind, requestsJson } from "./startup";

function warnAboutIgnoredHome(home: string, other: string): void {
  log.warn(color.yellow(`Ignoring ${other}: Hydra keeps its state in ${home}`), { output: process.stderr });
  log.info(color.dim(`To manage that fleet, pass ${HOME_FLAG} ${other} or set ${HOME_ENV}=${other}`), {
    output: process.stderr,
  });
}

async function main(argv: string[]): Promise<void> {
  const resolution = resolveHome(argv, process.env);
  const moved = movedCommandFailure(requestedCommand(resolution.argv));
  if (moved) throw moved;
  const kind = requestKind(resolution.argv);
  const ignored = ignoredWorkingDirectoryHome(resolution, kind, process.cwd());
  const config = loadConfig(resolution.home);
  if (ignored) warnAboutIgnoredHome(resolution.home, ignored);
  const failure = kind === "read" || kind === "write" ? configFailure(config) : undefined;
  if (failure) throw failure;
  await createHydraCli(config, ignored === undefined).main(resolution.argv);
}

const argv = process.argv.slice(2);
main(argv).catch((error: unknown) => {
  process.exit(renderFailure(error, { json: requestsJson(argv) }));
});
