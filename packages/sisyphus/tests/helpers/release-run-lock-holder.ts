import { withReleaseRunLock } from "../../src/services/release/run-lock";

await withReleaseRunLock(async () => {
  process.stdout.write("locked\n");
  await Bun.stdin.text();
});
