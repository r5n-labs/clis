import { afterEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { type GoldenRecord, writeGolden } from "../src/images";

const CLI_PATH = resolve(import.meta.dir, "../src/cli.ts");
const PRIVATE_DIR = 0o700;
const SUCCESS = 0;
const roots: string[] = [];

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

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { force: true, recursive: true });
});

function fixture() {
  const root = mkdtempSync(join(tmpdir(), "hydra-image-command-"));
  roots.push(root);
  const home = join(root, "home");
  mkdirSync(home, { mode: PRIVATE_DIR });
  writeFileSync(join(home, "config.json"), JSON.stringify({ profiles: {} }));
  return { home, root };
}

async function hydra(f: ReturnType<typeof fixture>, argv: readonly string[]) {
  const proc = Bun.spawn([process.execPath, CLI_PATH, ...argv], {
    cwd: f.root,
    env: { ...process.env, HOME: join(f.root, "user"), HYDRA_HOME: f.home, NO_COLOR: "1" },
    stderr: "pipe",
    stdout: "pipe",
  });
  const [exitCode, stdout, stderr] = await Promise.all([
    proc.exited,
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
  ]);
  return { exitCode, output: `${stdout}${stderr}`, stdout };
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
