import { afterAll, describe, expect, test } from "bun:test";
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const base = realpathSync(mkdtempSync(join(tmpdir(), "ariadne-fence.blood-tmp-")));
afterAll(() => rmSync(base, { force: true, recursive: true }));

const FENCE = join(import.meta.dir, "fence.ts");
const PRELOAD = join(import.meta.dir, "fence-preload.ts");
const BEGIN = `
const [module = "", root = "", ...paths] = process.argv.slice(2);
const { fenceFiles } = await import(module);
const noticedBy = (look) => { try { look(); return "nothing"; } catch (error) { return String(error); } };
`;
const EVERY_CHANGE = `
import * as whole from "node:fs";
import { appendFileSync, chmodSync, copyFileSync, cpSync, existsSync, linkSync, mkdirSync, mkdtempSync, openSync,
  renameSync, rmdirSync, rmSync, symlinkSync, truncateSync, unlinkSync, utimesSync, writeFileSync } from "node:fs";
import { rm, writeFile } from "node:fs/promises";
${BEGIN}
const requireUnfenced = fenceFiles(root);
const own = root + "/file";
const follows = {
  append: (path) => appendFileSync(path, "x"), chmod: (path) => chmodSync(path, 0o600), copy: (path) => copyFileSync(own, path),
  cp: (path) => cpSync(own, path), makeAll: (path) => mkdirSync(path, { recursive: true }), make: (path) => mkdirSync(path),
  open: (path) => openSync(path, "w"), temporary: (path) => mkdtempSync(path), truncate: (path) => truncateSync(path),
  utimes: (path) => utimesSync(path, 0, 0), whole: (path) => whole.writeFileSync(path, "x"), write: (path) => writeFileSync(path, "x"),
  writePromise: (path) => writeFile(path, "x"),
};
const stays = {
  link: (path) => linkSync(path, own + "-linked"), linkTo: (path) => linkSync(own, path), rename: (path) => renameSync(path, own + "-moved"),
  renameTo: (path) => renameSync(own, path), rm: (path) => rmSync(path, { force: true, recursive: true }), rmdir: (path) => rmdirSync(path),
  rmPromise: (path) => rm(path, { force: true }), symlink: (path) => symlinkSync(own, path), unlink: (path) => unlinkSync(path),
};
const told = [];
for (const [names, given] of [[follows, paths], [stays, paths.filter((path) => !/(linked|dangling)$/.test(path))]])
  for (const [name, change] of Object.entries(names))
    for (const path of given) {
      try {
        await change(path);
        told.push(name + " " + path + " was changed");
      } catch (error) {
        if (!String(error).includes("must not reach")) told.push(name + " " + path + ": " + error);
      }
    }
const noticed = noticedBy(requireUnfenced);
const again = fenceFiles(root);
writeFileSync(own, "changed");
mkdirSync(root + "/deep/er", { recursive: true });
renameSync(own, root + "/deep/file");
symlinkSync("/", root + "/deep/out");
rmSync(root + "/deep/out");
console.log(JSON.stringify({ again: noticedBy(again), inside: existsSync(root + "/deep/file"), noticed: noticed.includes("own-too/kept"), told }));
`;
const CHANGES_PAST_THE_FENCE = `
${BEGIN}
const told = [];
for (const path of paths) {
  const requireUnfenced = fenceFiles(root);
  await Bun.write(path, "THEIRS");
  told.push(noticedBy(requireUnfenced).includes(path + " is not what it was"));
}
const requireUnfenced = fenceFiles(root);
await Bun.write(root + "/file", "changed");
console.log(JSON.stringify({ inside: noticedBy(requireUnfenced), told }));
`;

type Fixture = { outside: string; own: string };
type Asked = { own: string; paths: readonly string[]; preload: string; text: string };

function fixture(name: string): Fixture {
  const own = join(base, name, "own");
  const outside = join(base, name, "own-too");
  for (const directory of [own, join(outside, "empty")]) mkdirSync(directory, { recursive: true });
  writeFileSync(join(own, "file"), "mine");
  writeFileSync(join(outside, "kept"), "theirs");
  symlinkSync(outside, join(own, "up"));
  symlinkSync(join(outside, "kept"), join(own, "linked"));
  symlinkSync(join(outside, "new"), join(own, "dangling"));
  return { outside, own };
}

function ask({ own, paths, preload, text }: Asked): { exitCode: number; stderr: string; stdout: string } {
  const script = join(base, "ask.ts");
  writeFileSync(script, text);
  const { exitCode, stderr, stdout } = Bun.spawnSync(
    [process.execPath, "--no-env-file", "--config=/dev/null", "--preload", preload, script, FENCE, own, ...paths],
    { cwd: base, env: { HOME: own, TMPDIR: own } },
  );
  return { exitCode, stderr: stderr.toString(), stdout: stdout.toString() };
}

describe("the fence of a query", () => {
  test("lets nothing change outside of the fixture, whichever way it is led there", () => {
    const { outside, own } = fixture("every");
    const beside = ["kept", "new", "empty", ""].map((name) => join(outside, name));
    const led = ["../own-too/kept", "up/kept", "up/new", "up/../kept", "up/..", "linked", "dangling"].map(
      (name) => `${own}/${name}`,
    );
    const paths = [...beside, ...led];
    const { exitCode, stderr, stdout } = ask({ own, paths, preload: PRELOAD, text: EVERY_CHANGE });
    expect(stderr).toBe("");
    expect(exitCode).toBe(0);
    expect(JSON.parse(stdout)).toEqual({ again: "nothing", inside: true, noticed: true, told: [] });
    expect(readdirSync(outside).sort()).toEqual(["empty", "kept"]);
    expect(readFileSync(join(outside, "kept"), "utf8")).toBe("theirs");
  });

  test("lets no query start where it does not reach the functions that the query imported", () => {
    const { outside, own } = fixture("unheld");
    const preload = join(base, "no-fence.ts");
    writeFileSync(preload, 'Reflect.set(globalThis, Symbol.for("ariadne.fence"), { check: null });\n');
    const { exitCode, stderr, stdout } = ask({ own, paths: [join(outside, "kept")], preload, text: EVERY_CHANGE });
    expect(stdout).toBe("");
    expect(exitCode).not.toBe(0);
    expect(stderr).toContain(`The fence does not hold in Bun ${Bun.version}, so no query may start`);
    expect(stderr).toContain(`--preload ${PRELOAD}`);
    expect(readdirSync(join(base, "unheld")).sort()).toEqual(["own", "own-too"]);
    expect(readFileSync(join(outside, "kept"), "utf8")).toBe("theirs");
  });

  test("notices a change that no function of node:fs made", () => {
    const { outside, own } = fixture("past");
    const paths = ["kept", "new", "empty/new"].map((name) => join(outside, name));
    const { stderr, stdout } = ask({ own, paths, preload: PRELOAD, text: CHANGES_PAST_THE_FENCE });
    expect(stderr).toBe("");
    expect(JSON.parse(stdout)).toEqual({ inside: "nothing", told: [true, true, true] });
  });
});
