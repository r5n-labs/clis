import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tempDirectoryFactory } from "@r5n/cli-core/testing";
import { type GoldenRecord, writeGolden } from "../src/images";
import { hydraEnv, runHydra } from "./helpers/cli";

const PRIVATE_DIR = 0o700;
const SUCCESS = 0;
const FAILURE = 1;

const PROMOTED: GoldenRecord = {
  base: `ghcr.io/cirruslabs/macos-tahoe-xcode@sha256:${"a".repeat(64)}`,
  builtAt: "2026-10-01T10:00:00.000Z",
  guestOs: "macos",
  name: "golden-macos-general-0123456789ab",
  promotedAt: "2026-10-02T10:00:00.000Z",
  runner: "2.338.2",
  sha256: { config: "b".repeat(64), disk: "c".repeat(64) },
  status: "promoted",
  variant: "general",
};
const CANDIDATE: GoldenRecord = {
  base: `ghcr.io/cirruslabs/ubuntu@sha256:${"d".repeat(64)}`,
  builtAt: "2026-11-01T10:00:00.000Z",
  guestOs: "linux",
  name: "golden-linux-secret-ba9876543210",
  runner: "2.338.2",
  sha256: { config: "e".repeat(64), disk: "f".repeat(64) },
  status: "candidate",
  variant: "secret",
};

const tempRoot = tempDirectoryFactory("hydra-image-command-");

function fixture() {
  const root = tempRoot();
  const home = join(root, "home");
  mkdirSync(home, { mode: PRIVATE_DIR });
  writeFileSync(join(home, "config.json"), JSON.stringify({ profiles: {} }));
  return { home, root };
}

async function hydra(f: ReturnType<typeof fixture>, argv: readonly string[]) {
  return runHydra(argv, { cwd: f.root, env: hydraEnv(f.root) });
}

test("image list prints each recorded golden, newest first, and --json writes them as one document", async () => {
  const f = fixture();
  const none = await hydra(f, ["image", "list", "--json"]);
  writeGolden(f.home, PROMOTED);
  writeGolden(f.home, CANDIDATE);

  const text = await hydra(f, ["image", "list"]);
  const json = await hydra(f, ["image", "list", "--json"]);

  expect(none.exitCode).toBe(SUCCESS);
  expect(JSON.parse(none.stdout)).toEqual({ goldens: [] });
  expect(text.exitCode).toBe(SUCCESS);
  expect(text.output).toContain("golden-linux-secret-ba9876543210  candidate");
  expect(text.output).toContain("linux · secret-bearing · built 2026-11-01T10:00:00.000Z");
  expect(text.output).toContain(`disk sha256 ${"c".repeat(64)}`);
  expect(text.output.indexOf(CANDIDATE.name)).toBeLessThan(text.output.indexOf(PROMOTED.name));
  expect(json.exitCode).toBe(SUCCESS);
  expect(JSON.parse(json.stdout)).toEqual({ goldens: [CANDIDATE, PROMOTED] });
});

test("image promote says how to continue when the golden is unknown or needs the owner's approval", async () => {
  const f = fixture();
  writeGolden(f.home, CANDIDATE);

  const unknown = await hydra(f, ["image", "promote", "golden-macos-general-000000000000"]);
  const unapproved = await hydra(f, ["image", "promote", CANDIDATE.name]);

  expect(unknown.exitCode).toBe(FAILURE);
  expect(unknown.output).toContain("hydra image list shows the recorded goldens");
  expect(unapproved.exitCode).toBe(FAILURE);
  expect(unapproved.output).toContain(
    "Review the candidate, then pass --approve with the disk SHA-256 that hydra image list shows",
  );
});
