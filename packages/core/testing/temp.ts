import { afterEach } from "bun:test";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const DEFAULT_PREFIX = "r5n-test-";

export function tempDirectoryFactory(prefix = DEFAULT_PREFIX): () => string {
  const created: string[] = [];
  afterEach(() => {
    for (const directory of created.splice(0)) rmSync(directory, { force: true, recursive: true });
  });
  return () => {
    const directory = realpathSync(mkdtempSync(join(tmpdir(), prefix)));
    created.push(directory);
    return directory;
  };
}
