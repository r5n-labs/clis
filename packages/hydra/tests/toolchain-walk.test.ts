import { afterEach, expect, test } from "bun:test";
import { appendFileSync, chmodSync, mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { type ToolchainLayout, toolchainLayout, walkToolchain } from "../src/toolchain";
import { removeRoots, tempRoot } from "./helpers/host";

const ROOT_UID = 0;
const SOFTNET_MODE = 0o4750;
const OPEN_DIRECTORY = 0o775;
const OTHER_WRITABLE_FILE = 0o646;
const PLAIN_MODE = 0o755;
const UNREADABLE = 0o000;
const roots: string[] = [];

afterEach(() => removeRoots(roots));

type Fixture = { layout: ToolchainLayout; owners: number[]; pathDirs: string[]; root: string };

function file(path: string, content: string, mode = PLAIN_MODE): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
  chmodSync(path, mode);
}

function sha256(content: string): string {
  return new Bun.CryptoHasher("sha256").update(content).digest("hex");
}

function installed(options: { unrecorded?: boolean } = {}): Fixture {
  const root = tempRoot(roots, "hydra-walk-");
  const layout = toolchainLayout(join(root, "opt/hydra"), join(root, "usr/local"));
  const tart = join(layout.prefix, "tart.app/Contents/MacOS/tart");
  const container = join(layout.containerRoot, "bin/container");
  const files: Record<string, string> = {
    [layout.bun]: "bun",
    [layout.cli]: "cli",
    [layout.hydra]: "wrapper",
    [layout.softnet]: "softnet",
    [container]: "container",
    [tart]: "tart",
  };
  for (const [path, content] of Object.entries(files)) file(path, content);
  chmodSync(layout.softnet, SOFTNET_MODE);
  symlinkSync(tart, layout.tart);
  const lines = Object.entries(files)
    .filter(([path]) => !(options.unrecorded && path === container))
    .map(([path, content]) => `${sha256(content)}  ${path}\n`);
  file(layout.manifest, lines.join(""), 0o644);
  const owners = [ROOT_UID, process.getuid?.() ?? ROOT_UID];
  return { layout, owners, pathDirs: [join(layout.prefix, "bin"), join(layout.containerRoot, "bin")], root };
}

function walk(fixture: Fixture, owners = fixture.owners) {
  return walkToolchain({ layout: fixture.layout, owners, pathDirs: fixture.pathDirs });
}

test("an intact toolchain passes: every recorded file matches and every path is writable only by its owner", async () => {
  const fixture = installed();

  const report = await walk(fixture);

  expect(report).toEqual({
    files: 6,
    findings: [],
    installed: true,
    manifest: fixture.layout.manifest,
    unreadable: [],
  });
});

test("a host without the toolchain reports it as not installed", async () => {
  const root = tempRoot(roots, "hydra-walk-");

  const report = await walkToolchain({ layout: toolchainLayout(join(root, "opt/hydra")), pathDirs: [] });

  expect(report.installed).toBe(false);
  expect(report.findings).toEqual([]);
});

test("a directory its group can write fails, naming the directory", async () => {
  const fixture = installed();
  chmodSync(dirname(fixture.layout.bun), OPEN_DIRECTORY);

  const { findings } = await walk(fixture);

  expect(findings.map(({ detail, path }) => ({ detail, path }))).toEqual([
    { detail: "is writable by its group or by other users", path: dirname(fixture.layout.bun) },
  ]);
});

test("a file others can write fails", async () => {
  const fixture = installed();
  chmodSync(fixture.layout.cli, OTHER_WRITABLE_FILE);

  const { findings } = await walk(fixture);

  expect(findings.map((finding) => finding.path)).toEqual([fixture.layout.cli]);
});

test.skipIf(process.getuid?.() === ROOT_UID)(
  "a recorded file this account cannot read is skipped, not fatal, as softnet is for accounts outside its group",
  async () => {
    const fixture = installed();
    chmodSync(fixture.layout.bun, UNREADABLE);

    const report = await walk(fixture);

    expect(report.files).toBe(5);
    expect(report.unreadable).toEqual([fixture.layout.bun]);
    expect(report.findings).toEqual([]);
  },
);

test("a file changed after the install fails on its checksum", async () => {
  const fixture = installed();
  appendFileSync(fixture.layout.cli, "injected");

  const { files, findings } = await walk(fixture);

  expect(files).toBe(5);
  expect(findings).toHaveLength(1);
  expect(findings[0]?.path).toBe(fixture.layout.cli);
  expect(findings[0]?.detail).toContain(`but ${sha256("cli")} was recorded at install`);
});

test("only root may own anything Hydra runs from", async () => {
  const fixture = installed();

  const { findings } = await walk(fixture, [ROOT_UID]);

  expect(findings).toContainEqual({
    detail: `is owned by uid ${process.getuid?.()}, not root`,
    fix: `Make ${fixture.root} owned by root and writable only by root, or move it out of the path Hydra runs from`,
    path: fixture.root,
  });
  expect(findings.map((finding) => finding.path)).toContain(fixture.layout.softnet);
});

test("a binary Hydra needs that the checksums do not record fails", async () => {
  const fixture = installed({ unrecorded: true });

  const { findings } = await walk(fixture);

  expect(findings).toEqual([
    {
      detail: "is not in the recorded checksums",
      fix: "Run the install script from hydra toolchain print --script again",
      path: join(fixture.layout.containerRoot, "bin/container"),
    },
  ]);
});

test("softnet must stay setuid root and runnable only by its group", async () => {
  const fixture = installed();
  chmodSync(fixture.layout.softnet, PLAIN_MODE);

  const { findings } = await walk(fixture);

  expect(findings).toHaveLength(1);
  expect(findings[0]?.path).toBe(fixture.layout.softnet);
  expect(findings[0]?.detail).toContain("mode 0755");
});

test("a link in a directory on the service PATH that leads somewhere others can write fails", async () => {
  const fixture = installed();
  const elsewhere = join(fixture.root, "elsewhere");
  file(join(elsewhere, "uname"), "uname");
  chmodSync(elsewhere, OPEN_DIRECTORY);
  const link = join(fixture.layout.containerRoot, "bin/uname");
  symlinkSync(join(elsewhere, "uname"), link);
  symlinkSync(join(fixture.root, "missing"), join(fixture.layout.containerRoot, "bin/gone"));

  const { findings } = await walk(fixture);

  expect(findings).toEqual([
    {
      detail: `is writable by its group or by other users (reached from ${link})`,
      fix: `Make ${elsewhere} owned by root and writable only by root, or move it out of the path Hydra runs from`,
      path: elsewhere,
    },
    {
      detail: "leads through a link to a missing file",
      fix: "Remove the link",
      path: join(fixture.layout.containerRoot, "bin/gone"),
    },
  ]);
});

test("a chain of links fails when a link along the way sits where others can write, even if the target is sound", async () => {
  const fixture = installed();
  const target = join(fixture.layout.prefix, "lib/sound");
  file(target, "sound");
  const hop = join(fixture.root, "hop");
  mkdirSync(hop);
  chmodSync(hop, OPEN_DIRECTORY);
  symlinkSync(target, join(hop, "middle"));
  const link = join(fixture.layout.containerRoot, "bin/chained");
  symlinkSync(join(hop, "middle"), link);

  const { findings } = await walk(fixture);

  expect(findings).toEqual([
    {
      detail: `is writable by its group or by other users (reached from ${link})`,
      fix: `Make ${hop} owned by root and writable only by root, or move it out of the path Hydra runs from`,
      path: hop,
    },
  ]);
});

test("a link loop on the service PATH fails instead of hanging the walk", async () => {
  const fixture = installed();
  const first = join(fixture.layout.containerRoot, "bin/first");
  const second = join(fixture.layout.containerRoot, "bin/second");
  symlinkSync(second, first);
  symlinkSync(first, second);

  const { findings } = await walk(fixture);

  expect(findings).toEqual([
    { detail: "leads through too many links", fix: "Remove the link", path: first },
    { detail: "leads through too many links", fix: "Remove the link", path: second },
  ]);
});
