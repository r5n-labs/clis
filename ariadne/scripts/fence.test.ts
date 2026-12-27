import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const base = mkdtempSync(join(tmpdir(), "ariadne-fence.blood-tmp-"));
const own = join(base, "own");
const outside = join(base, "own-too");
for (const directory of [own, join(outside, "empty")]) mkdirSync(directory, { recursive: true });
writeFileSync(join(own, "file"), "mine");
writeFileSync(join(outside, "kept"), "theirs");
symlinkSync(outside, join(own, "up"));
symlinkSync(join(outside, "kept"), join(own, "linked"));
symlinkSync(join(outside, "new"), join(own, "dangling"));
afterAll(() => rmSync(base, { force: true, recursive: true }));

const ASK = `
import * as whole from "node:fs";
import { appendFileSync, chmodSync, copyFileSync, cpSync, existsSync, linkSync, mkdirSync, mkdtempSync, openSync,
  renameSync, rmdirSync, rmSync, symlinkSync, truncateSync, unlinkSync, utimesSync, writeFileSync } from "node:fs";
import { rm, writeFile } from "node:fs/promises";
const [module = "", root = "", ...paths] = process.argv.slice(2);
const { fenceFiles } = await import(module);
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
let noticed = "nothing was noticed";
try { requireUnfenced(); } catch (error) { noticed = String(error); }
const again = fenceFiles(root);
writeFileSync(own, "changed");
mkdirSync(root + "/deep/er", { recursive: true });
renameSync(own, root + "/deep/file");
symlinkSync("/", root + "/deep/out");
rmSync(root + "/deep/out");
again();
console.log(JSON.stringify({ inside: existsSync(root + "/deep/file"), noticed: noticed.includes("own-too/kept"), told }));
`;

describe("the fence of a query", () => {
  test("lets nothing change outside of the fixture, whichever way it is led there", () => {
    const script = join(base, "ask.ts");
    writeFileSync(script, ASK);
    const paths = ["kept", "new", "empty", ""].map((name) => join(outside, name));
    const led = ["../own-too/kept", "up/kept", "up/new", "up/../kept", "up/..", "linked", "dangling"].map(
      (name) => `${own}/${name}`,
    );
    const module = join(import.meta.dir, "fence.ts");
    const { exitCode, stderr, stdout } = Bun.spawnSync(
      [process.execPath, "--no-env-file", "--config=/dev/null", script, module, own, ...paths, ...led],
      { cwd: base, env: { HOME: own, TMPDIR: own } },
    );
    expect(stderr.toString()).toBe("");
    expect(exitCode).toBe(0);
    expect(JSON.parse(stdout.toString())).toEqual({ inside: true, noticed: true, told: [] });
    expect(readdirSync(outside).sort()).toEqual(["empty", "kept"]);
    expect(readFileSync(join(outside, "kept"), "utf8")).toBe("theirs");
  });
});
