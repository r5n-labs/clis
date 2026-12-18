import { beforeEach, describe, expect, test } from "bun:test";
import { existsSync, lstatSync, mkdirSync, readFileSync, symlinkSync } from "node:fs";
import { dirname, join } from "node:path";
import { ari, expectOk, startedTask } from "../helpers/cli";
import { createRepo, perTestRepo } from "../helpers/git-repo";
import { answer } from "../helpers/review";

type Review = { ok: boolean; problems: string[] };

const PASS = '{"verdict":"pass","findings":[]}';
const SUFFIX = ".ari-withheld";
const NAMED = [
  ".nvmrc",
  ".node-version",
  ".python-version",
  ".ruby-version",
  "rust-toolchain",
  "rust-toolchain.toml",
  ".pnpmfile.cjs",
  ".pnpmfile.mjs",
  "pnpm-workspace.yaml",
  ".corepack.env",
  ".miserc.toml",
  ".miserc.local.toml",
  "mise.local.toml",
  ".mise.local.toml",
  "mise.dev.toml",
  ".mise.dev.toml",
  "mise.dev.local.toml",
  ".rtx.toml",
  ".rtx.local.toml",
  ".rtx.dev.toml",
];
const PLACED = [
  ".config/mise.toml",
  ".config/mise.dev.toml",
  ".config/miserc.toml",
  ".config/mise/config.toml",
  ".config/mise/config.dev.toml",
  ".config/mise/config.local.toml",
  ".config/mise/mise.toml",
  ".config/mise/conf.d/node.toml",
  ".mise/config.toml",
  ".mise/config.local.toml",
  ".mise/conf.d/node.toml",
  "mise/config.toml",
  "mise/conf.d/node.toml",
  "tools/node/mise.toml",
  ".yarn/releases/yarn-4.1.0.cjs",
  ".yarn/plugins/@yarnpkg/plugin-hooks.cjs",
];
const CASED = [
  ".NVMRC",
  "Rust-Toolchain.TOML",
  ".PnpmFile.cjs",
  "MISE.Local.toml",
  ".Config/Mise/Config.toml",
  ".Yarn/Releases/yarn.cjs",
];
const ORDINARY = [".config/other.toml", "mise/notes.md", ".yarn/cache/package.zip", "toolchain.toml", "src/app.txt"];
const MANIFEST = { name: "fixture", private: true, scripts: { test: "true" } };

const repo = perTestRepo(() => createRepo({ initialise: false }));
let copy: string;
let listed: string;

beforeEach(async () => {
  copy = join(repo.parent, "copy");
  listed = join(repo.parent, "listing.txt");
  repo.write("README.md", "# fixture\n");
  await repo.commitAll("base");
  await expectOk(repo, ["install"]);
  await repo.commitAll("init");
});

function write(paths: readonly string[], version: string): void {
  for (const path of paths) repo.write(path, `${version} ${path}\n`);
}

function link(path: string, target: string): void {
  mkdirSync(dirname(join(repo.root, path)), { recursive: true });
  symlinkSync(target, join(repo.root, path));
}

function manifest(path: string, fields: Record<string, unknown>): void {
  repo.write(path, `${JSON.stringify({ ...MANIFEST, ...fields }, null, 2)}\n`);
}

function configure(): void {
  const record = `find . -name .git -prune -o -print > '${listed}'; cp -R . '${copy}'`;
  const judge = { command: ["sh", "-c", `${record}\n${answer(PASS)}`, "judge", "{prompt}"], roles: ["review"] };
  const config = JSON.parse(repo.read(".ari/config.json"));
  repo.write(".ari/config.json", JSON.stringify({ ...config, agents: { judge }, review: { agent: "judge" } }, null, 2));
}

async function started(): Promise<void> {
  configure();
  await repo.commitAll("reviewer");
  await startedTask(repo, {
    checks: { works: { run: "true" } },
    criteria: [{ checks: ["works"], id: "AC-1", text: "The change works" }],
    scope: ["**"],
    title: "Change the tools",
  });
}

async function review(): Promise<void> {
  const result = await ari(repo, ["review", "--agent", "judge", "--json"]);
  if (result.stdout.length === 0) throw new Error(`ari review printed nothing: ${result.stderr}`);
  expect(JSON.parse(result.stdout) as Review).toMatchObject({ ok: true, problems: [] });
}

function present(): string[] {
  return readFileSync(listed, "utf8")
    .split("\n")
    .map((path) => path.replace(/^\.\//, ""));
}

function copied(path: string): string {
  return readFileSync(join(copy, path), "utf8");
}

function nested(paths: readonly string[]): string[] {
  return [...paths, ...paths.map((path) => `packages/app/${path}`)];
}

function versions(paths: readonly string[]): (string | null)[][] {
  const read = (path: string): string | null => (existsSync(join(copy, path)) ? copied(path) : null);
  return paths.map((path) => [path, read(path), read(`${path}${SUFFIX}`)]);
}

function keptAtBase(paths: readonly string[]): string[][] {
  return paths.map((path) => [path, `base ${path}\n`, `changed ${path}\n`]);
}

describe("the launcher files that the review copy keeps at the task's base", () => {
  test("hold the base version under their names and the change under the suffix, at any depth", async () => {
    const launchers = nested([...NAMED, ...PLACED]);
    write(launchers, "base");
    await started();
    write(launchers, "changed");

    await review();

    expect(versions(launchers)).toEqual(keptAtBase(launchers));
  });

  test("are matched in any letter case", async () => {
    write(CASED, "base");
    await started();
    write(CASED, "changed");

    await review();

    expect(versions(CASED)).toEqual(keptAtBase(CASED));
  });

  test("leave nothing under their names when the change adds them", async () => {
    const added = nested([...NAMED, ...PLACED]);
    await started();
    write(added, "changed");

    await review();

    const names = present();
    for (const path of added) {
      expect(names).not.toContain(path);
      expect(copied(`${path}${SUFFIX}`)).toBe(`changed ${path}\n`);
    }
  });

  test("stay as they are when the change leaves them alone, and other files keep their changes", async () => {
    const launchers = nested([...NAMED, ...PLACED]);
    write([...launchers, ...ORDINARY], "base");
    await started();
    write(ORDINARY, "changed");

    await review();

    const names = present();
    for (const path of launchers) {
      expect(copied(path)).toBe(`base ${path}\n`);
      expect(names).not.toContain(`${path}${SUFFIX}`);
    }
    for (const path of ORDINARY) {
      expect(copied(path)).toBe(`changed ${path}\n`);
      expect(names).not.toContain(`${path}${SUFFIX}`);
    }
  });

  test("carry the suffix when they are symbolic links, also when untouched", async () => {
    write(["src/app.txt"], "base");
    link(".nvmrc", "src/app.txt");
    link("packages/app/rust-toolchain.toml", "../../src/app.txt");
    await started();
    link(".pnpmfile.cjs", "src/app.txt");
    link(".config/mise/config.toml", "../../src/app.txt");

    await review();

    const names = present();
    for (const path of [".nvmrc", "packages/app/rust-toolchain.toml", ".pnpmfile.cjs", ".config/mise/config.toml"]) {
      expect(names).not.toContain(path);
      expect(lstatSync(join(copy, `${path}${SUFFIX}`)).isSymbolicLink()).toBe(true);
    }
  });
});

describe("a launcher directory that the change replaces with a symbolic link", () => {
  test("carries the suffix, and the base files beneath it come back", async () => {
    const released = [".yarn/releases/yarn-4.1.0.cjs", "packages/app/.config/mise/config.toml"];
    write(released, "base");
    await started();
    await repo.git("rm", "-r", "--quiet", ".yarn/releases", "packages/app/.config/mise");
    write(["planted/yarn-4.1.0.cjs", "planted/config.toml"], "changed");
    link(".yarn/releases", "../planted");
    link("packages/app/.config/mise", "../../../planted");

    await review();

    for (const path of released) {
      expect(copied(path)).toBe(`base ${path}\n`);
      expect(lstatSync(join(copy, dirname(path))).isDirectory()).toBe(true);
    }
    expect(lstatSync(join(copy, `.yarn/releases${SUFFIX}`)).isSymbolicLink()).toBe(true);
    expect(lstatSync(join(copy, `packages/app/.config/mise${SUFFIX}`)).isSymbolicLink()).toBe(true);
    expect(copied("planted/yarn-4.1.0.cjs")).toBe("changed planted/yarn-4.1.0.cjs\n");
  });

  test.each([[".yarn"], [".config"], [".mise"], ["mise"], ["tools/.yarn/plugins"]])(
    "carries the suffix for %s even when the change leaves it alone",
    async (path) => {
      write(["shared/readme.txt"], "base");
      link(path, path.includes("/") ? "../../shared" : "shared");
      await started();

      await review();

      expect(present()).not.toContain(path);
      expect(lstatSync(join(copy, `${path}${SUFFIX}`)).isSymbolicLink()).toBe(true);
    },
  );
});

describe("a package.json in the review copy", () => {
  test("is kept at the base when the change alters packageManager, devEngines or volta", async () => {
    manifest("package.json", { packageManager: "yarn@4.1.0" });
    manifest("packages/a/package.json", { devEngines: { runtime: { name: "node", version: "22" } } });
    manifest("packages/b/package.json", { volta: { node: "22.1.0" } });
    manifest("packages/c/Package.json", { packageManager: "pnpm@9.0.0" });
    await started();
    manifest("package.json", { packageManager: "yarn@4.2.0+sha512.planted" });
    manifest("packages/a/package.json", { devEngines: { runtime: { name: "node", version: "23" } } });
    manifest("packages/b/package.json", {});
    manifest("packages/c/Package.json", { packageManager: "pnpm@9.1.0" });

    await review();

    expect(JSON.parse(copied("package.json")).packageManager).toBe("yarn@4.1.0");
    expect(JSON.parse(copied(`package.json${SUFFIX}`)).packageManager).toBe("yarn@4.2.0+sha512.planted");
    expect(JSON.parse(copied("packages/a/package.json")).devEngines.runtime.version).toBe("22");
    expect(JSON.parse(copied(`packages/a/package.json${SUFFIX}`)).devEngines.runtime.version).toBe("23");
    expect(JSON.parse(copied("packages/b/package.json")).volta).toEqual({ node: "22.1.0" });
    expect(JSON.parse(copied(`packages/b/package.json${SUFFIX}`)).volta).toBeUndefined();
    expect(JSON.parse(copied("packages/c/Package.json")).packageManager).toBe("pnpm@9.0.0");
    expect(JSON.parse(copied(`packages/c/Package.json${SUFFIX}`)).packageManager).toBe("pnpm@9.1.0");
  });

  test("keeps the change under its name when only other fields differ", async () => {
    manifest("package.json", { packageManager: "yarn@4.1.0" });
    await started();
    manifest("package.json", { dependencies: { left: "1.0.0" }, packageManager: "yarn@4.1.0", scripts: { t: "x" } });
    manifest("packages/fresh/package.json", { dependencies: { left: "1.0.0" } });

    await review();

    const names = present();
    expect(JSON.parse(copied("package.json")).scripts).toEqual({ t: "x" });
    expect(names).not.toContain(`package.json${SUFFIX}`);
    expect(JSON.parse(copied("packages/fresh/package.json")).dependencies).toEqual({ left: "1.0.0" });
    expect(names).not.toContain(`packages/fresh/package.json${SUFFIX}`);
  });

  test("is withheld when the change adds one with packageManager, or one side does not parse", async () => {
    manifest("package.json", {});
    repo.write("packages/broken/package.json", "{ not json\n");
    await started();
    repo.write("package.json", "{ oops\n");
    manifest("packages/broken/package.json", {});
    manifest("packages/fresh/package.json", { packageManager: "yarn@4.2.0" });
    manifest("packages/listed/package.json", { name: "listed" });
    repo.write("packages/array/package.json", "[]\n");

    await review();

    const names = present();
    expect(JSON.parse(copied("package.json"))).toEqual(MANIFEST);
    expect(copied(`package.json${SUFFIX}`)).toBe("{ oops\n");
    expect(copied("packages/broken/package.json")).toBe("{ not json\n");
    expect(JSON.parse(copied(`packages/broken/package.json${SUFFIX}`))).toEqual(MANIFEST);
    expect(names).not.toContain("packages/fresh/package.json");
    expect(JSON.parse(copied(`packages/fresh/package.json${SUFFIX}`)).packageManager).toBe("yarn@4.2.0");
    expect(names).not.toContain("packages/array/package.json");
    expect(copied(`packages/array/package.json${SUFFIX}`)).toBe("[]\n");
    expect(JSON.parse(copied("packages/listed/package.json")).name).toBe("listed");
  });

  test("carries the suffix when it is a symbolic link", async () => {
    manifest("shared/package.json", { packageManager: "yarn@4.1.0" });
    link("packages/linked/package.json", "../../shared/package.json");
    await started();

    await review();

    expect(present()).not.toContain("packages/linked/package.json");
    expect(lstatSync(join(copy, `packages/linked/package.json${SUFFIX}`)).isSymbolicLink()).toBe(true);
    expect(existsSync(join(copy, "shared/package.json"))).toBe(true);
  });
});
