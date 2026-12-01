import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { ReleaseLedger } from "../../src/services/release-ledger";
import * as storage from "../../src/services/release-ledger/storage";

const PACKAGE_COUNT = 4;
const REGISTRY = "https://registry.npmjs.org/";

function packageName(index: number): string {
  return `@fixture/pkg-${index}`;
}

async function createRepository(): Promise<string> {
  const root = mkdtempSync(join(tmpdir(), "sisyphus-ledger-integrity-"));
  for (let index = 0; index < PACKAGE_COUNT; index += 1) {
    const file = join(root, `packages/pkg-${index}/package.json`);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, `${JSON.stringify({ name: packageName(index), version: "1.0.0" })}\n`);
  }
  await Bun.$`git init -q -b main`.cwd(root).quiet();
  await Bun.$`git config user.email ledger@test.local`.cwd(root).quiet();
  await Bun.$`git config user.name "Ledger Test"`.cwd(root).quiet();
  await Bun.$`git add -A`.cwd(root).quiet();
  await Bun.$`git commit -q -m init`.cwd(root).quiet();
  return root;
}

async function createNpmLedger(root: string): Promise<ReleaseLedger> {
  return ReleaseLedger.create(
    {
      options: {
        changelog: false,
        createRelease: false,
        dryRun: false,
        npm: true,
        npmTag: "latest",
        publishOnly: false,
        push: false,
        tags: false,
      },
      packages: Array.from({ length: PACKAGE_COUNT }, (_, index) => ({
        file: `packages/pkg-${index}/package.json`,
        isPrivate: false,
        name: packageName(index),
        newVersion: "1.0.1",
        oldVersion: "1.0.0",
      })),
      stones: [{ id: "0001-release", message: "ship it", patch: [packageName(0)] }],
    },
    root,
  );
}

async function recordArtifacts(ledger: ReleaseLedger, root: string): Promise<void> {
  for (let index = 0; index < PACKAGE_COUNT; index += 1) {
    const source = join(root, `artifact-${index}.tgz`);
    writeFileSync(source, `artifact ${index}`);
    await ledger.setArtifact(packageName(index), source);
  }
}

describe("release ledger artefact integrity", () => {
  const roots: string[] = [];

  afterEach(() => {
    for (const root of roots.splice(0)) rmSync(root, { force: true, recursive: true });
  });

  test("hashes each artefact once when it is recorded instead of on every ledger write", async () => {
    const root = await createRepository();
    roots.push(root);
    const ledger = await createNpmLedger(root);
    const integrity = spyOn(storage, "calculateIntegrity");

    try {
      await recordArtifacts(ledger, root);
      expect(integrity).toHaveBeenCalledTimes(PACKAGE_COUNT);

      for (let index = 0; index < PACKAGE_COUNT; index += 1) {
        await ledger.setNpmRegistry(packageName(index), REGISTRY);
        await ledger.markNpm(packageName(index), "started");
        await ledger.markNpm(packageName(index), "completed");
      }
      expect(integrity).toHaveBeenCalledTimes(PACKAGE_COUNT);
    } finally {
      integrity.mockRestore();
    }
  });

  test("re-verifies every artefact when the ledger is loaded and before an artefact is published", async () => {
    const root = await createRepository();
    roots.push(root);
    const ledger = await createNpmLedger(root);
    await recordArtifacts(ledger, root);
    const tampered = packageName(PACKAGE_COUNT - 1);
    writeFileSync(ledger.resolveArtifactPath(tampered), "tampered");

    await ledger.setNpmRegistry(packageName(0), REGISTRY);
    await expect(ledger.verifyArtifact(tampered)).rejects.toThrow(
      `Invalid release ledger artifact for ${tampered}: sha512 integrity mismatch`,
    );
    await expect(ReleaseLedger.loadActive(root)).rejects.toThrow(
      `Invalid release ledger artifact for ${tampered}: sha512 integrity mismatch`,
    );
  });
});
