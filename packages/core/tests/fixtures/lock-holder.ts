import fs from "node:fs";
import { join } from "node:path";
import { withFileLock } from "../../src/util/file-lock";

const STALE_AFTER_MS = 5_000;
const POLL_MS = 5;
const GUARD_MARK = ".break";
const READ_ONLY = "r";

const [path = "", control = "", name = "", pauses = ""] = process.argv.slice(2);
const lockPath = `${path}.lock`;
const pending = new Set(pauses.split(",").filter((point) => point.length > 0));

function pause(point: string): void {
  if (!pending.delete(point)) return;
  fs.writeFileSync(join(control, `${name}.${point}`), "");
  while (!fs.existsSync(join(control, `${name}.${point}.go`))) Bun.sleepSync(POLL_MS);
}

const statSync = fs.statSync;
const openSync = fs.openSync;
const rmSync = fs.rmSync;

function staleGuard(target: fs.PathLike, stats: { mtimeMs: number | bigint } | undefined): boolean {
  return (
    String(target).includes(GUARD_MARK) && stats !== undefined && Date.now() - Number(stats.mtimeMs) > STALE_AFTER_MS
  );
}

fs.statSync = ((target: fs.PathLike, options?: fs.StatSyncOptions) => {
  const stats = statSync(target, options);
  if (staleGuard(target, stats)) pause("guard");
  return stats;
}) as typeof fs.statSync;

fs.openSync = ((target: fs.PathLike, flags: fs.OpenMode = READ_ONLY, mode?: fs.Mode) => {
  const descriptor = openSync(target, flags, mode);
  if (flags === READ_ONLY && staleGuard(target, fs.fstatSync(descriptor))) pause("guard");
  return descriptor;
}) as typeof fs.openSync;

fs.rmSync = (target: fs.PathLike, options?: fs.RmOptions) => {
  if (String(target) === lockPath) pause("remove");
  if (String(target).includes(GUARD_MARK)) pause("cleanup");
  rmSync(target, options);
};

withFileLock(path, () => {
  const inside = fs.readdirSync(control).filter((entry) => entry.endsWith(".in"));
  if (inside.length > 0) fs.writeFileSync(join(control, "overlap"), `${name} entered while ${inside.join(", ")} held`);
  fs.writeFileSync(join(control, `${name}.in`), "");
  while (!fs.existsSync(join(control, `${name}.release`))) Bun.sleepSync(POLL_MS);
  fs.unlinkSync(join(control, `${name}.in`));
});
