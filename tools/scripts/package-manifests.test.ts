import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

type PackageManifest = {
  files?: string[];
  name: string;
  private?: boolean;
  repository?: { type: string; url: string };
  types?: string;
};

const PACKAGES_ROOT = join(import.meta.dir, "../../packages");
const REPOSITORY = { type: "git", url: "git+https://github.com/r5n-labs/clis.git" };
const publishedManifests = readdirSync(PACKAGES_ROOT)
  .map((name) => join(PACKAGES_ROOT, name, "package.json"))
  .filter((path) => existsSync(path))
  .map((path) => JSON.parse(readFileSync(path, "utf8")) as PackageManifest)
  .filter((manifest) => !manifest.private);

describe("published package manifests", () => {
  test.each(publishedManifests.map((manifest) => [manifest.name, manifest] as const))(
    "%s only declares a types entry that its tarball ships",
    (_name, manifest) => {
      if (manifest.types === undefined) return;
      const shipped = (manifest.files ?? []).some(
        (entry) => manifest.types === entry || manifest.types?.startsWith(`${entry}/`),
      );
      expect(shipped, `types ${manifest.types} is outside files ${JSON.stringify(manifest.files)}`).toBe(true);
    },
  );

  test.each(publishedManifests.map((manifest) => [manifest.name, manifest] as const))(
    "%s names the repository that npm provenance checks",
    (_name, manifest) => {
      expect(manifest.repository).toEqual(REPOSITORY);
    },
  );
});
