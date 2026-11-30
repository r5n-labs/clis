import { color, Exit, log } from "@r5n/cli-core";

export const MIGRATING_URL = "https://github.com/r5n-labs/clis/blob/develop/packages/hydra/docs/migrating.md";

const DEPRECATION_TEXT = "Profiles are deprecated: pools run each job in a fresh guest that Hydra destroys afterwards";
const MIGRATING_HINT = `Move this fleet to pools: ${MIGRATING_URL}`;

const MOVED_COMMANDS: ReadonlyMap<string, string> = new Map([
  ["cleanup", "legacy cleanup"],
  ["create", "legacy create"],
  ["init", "legacy init"],
  ["logs", "legacy logs"],
  ["profile", "legacy profile"],
  ["reconcile", "legacy reconcile"],
  ["remove", "legacy remove"],
  ["start", "legacy start"],
  ["status", "legacy status"],
  ["stop", "legacy halt"],
  ["update", "legacy update"],
]);

export function warnProfilesDeprecated(): void {
  log.warn(color.yellow(DEPRECATION_TEXT));
  log.info(color.dim(MIGRATING_HINT));
}

export function movedCommandFailure(command: string | undefined): Exit | undefined {
  const moved = command === undefined ? undefined : MOVED_COMMANDS.get(command);
  if (moved === undefined) return undefined;
  return new Exit(
    `hydra ${command} is now hydra ${moved}: profiles are deprecated in favour of pools`,
    `Run hydra ${moved} --help for its options. ${MIGRATING_HINT}`,
  );
}
