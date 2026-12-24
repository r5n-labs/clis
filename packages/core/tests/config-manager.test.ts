import { describe, expect, test } from "bun:test";
import {
  chmodSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { ConfigManager } from "../src/config-manager";
import { Exit } from "../src/exit";
import { tempDirectoryFactory } from "../testing";
import { demo, jsonDocument } from "./helpers/demo";

const tempDirectory = tempDirectoryFactory("core-config-");
const PRIVATE_MODE = 0o600;
const READ_ONLY_DIRECTORY_MODE = 0o555;
const WRITABLE_DIRECTORY_MODE = 0o755;
const MODE_MASK = 0o777;
const CONCURRENT_WRITERS = 8;
const KEYS_PER_WRITER = 5;
const LONG_AGO = new Date(0);
const CONFIG_WRITER = `${import.meta.dir}/fixtures/config-writer.ts`;
const CONFIG_REPLACER = `${import.meta.dir}/fixtures/config-replacer.ts`;
const SAVES_DURING_REPLACEMENT = 500;

function fixture() {
  const root = tempDirectory();
  return { path: join(root, "config.json"), root };
}

function caught(action: () => void): unknown {
  try {
    action();
  } catch (error) {
    return error;
  }
  return undefined;
}

describe("ConfigManager", () => {
  test.each(["{broken", "null", "[]", '"text"'])("never overwrites invalid config %s", (content) => {
    const { path } = fixture();
    writeFileSync(path, content);
    const config = new ConfigManager(path, { profiles: {} });

    expect(config.get("profiles")).toEqual({});
    expect(() => config.set("profiles", { replacement: true })).toThrow("Cannot overwrite unreadable config");
    expect(() => config.save({ profiles: {} })).toThrow("Cannot overwrite unreadable config");
    expect(readFileSync(path, "utf8")).toBe(content);
  });

  test("saves complete JSON without changing file permissions or leaving temporary files", () => {
    const { path, root } = fixture();
    writeFileSync(path, '{"value":"before"}');
    chmodSync(path, PRIVATE_MODE);
    const config = new ConfigManager(path, { value: "default" });

    config.set("value", "after");

    expect(JSON.parse(readFileSync(path, "utf8"))).toEqual({ value: "after" });
    expect(statSync(path).mode & MODE_MASK).toBe(PRIVATE_MODE);
    expect(readdirSync(root)).toEqual(["config.json"]);
  });

  test.each([
    { case: "an existing target", content: '{"value":"before"}', target: "target.json" },
    { case: "a target that does not exist yet", target: join("dotfiles", "target.json") },
    { case: "a missing target through a chain of links", links: { "next.json": "last.json" }, target: "next.json" },
    {
      case: "a missing target above a linked directory",
      directory: "home",
      links: { home: join("real", "deep") },
      target: "../shared/config.json",
    },
    {
      case: "a missing target beside a linked directory in its own path",
      links: { linked: join("real", "deep") },
      target: "linked/../config.json",
    },
  ])("atomic saves preserve a config symlink to $case", ({ content, directory = ".", links = {}, target }) => {
    const { root } = fixture();
    mkdirSync(join(root, "real", "deep"), { recursive: true });
    for (const [link, to] of Object.entries(links)) symlinkSync(to, join(root, link));
    const path = join(root, directory, "config.json");
    symlinkSync(target, path);
    if (content !== undefined) writeFileSync(path, content);
    const linkPaths = [path, ...Object.keys(links).map((link) => join(root, link))];

    new ConfigManager(path, { value: "default" }).set("value", "after");

    for (const link of linkPaths) expect(lstatSync(link).isSymbolicLink()).toBe(true);
    expect(JSON.parse(readFileSync(path, "utf8"))).toEqual({ value: "after" });
  });

  test("refuses to save through a link that cannot be followed", () => {
    const { path, root } = fixture();
    symlinkSync("missing/../target.json", path);

    const failure = caught(() => new ConfigManager(path, { value: "default" }).set("value", "after"));

    expect(failure).toMatchObject({ _tag: "ConfigError", exitCode: 1 });
    expect(readdirSync(root)).toEqual(["config.json"]);
  });

  test("getAll and separate instances do not share nested defaults", () => {
    const { path } = fixture();
    const defaults = { profiles: { primary: { labels: ["initial"] } } };
    const config = new ConfigManager(path, defaults);
    const second = new ConfigManager(path, defaults);

    config.getAll().profiles.primary.labels.push("copy");
    expect(config.get("profiles").primary.labels).toEqual(["initial"]);
    config.get("profiles").primary.labels.push("local");
    expect(second.get("profiles").primary.labels).toEqual(["initial"]);
    expect(defaults.profiles.primary.labels).toEqual(["initial"]);
  });

  test.each(['{"__proto__":{"retained":true},"normal":1}', '{"profiles":{"__proto__":{"retained":true},"normal":{}}}'])(
    "retains own prototype-sensitive JSON keys across load and save: %s",
    (content) => {
      const { path } = fixture();
      writeFileSync(path, content);
      const defaults = { profiles: {} };
      const config = new ConfigManager<Record<string, unknown>>(path, defaults);
      const expected = { ...defaults, ...JSON.parse(content) };
      const loaded = config.getAll();

      expect(loaded).toEqual(expected);
      expect(Object.getOwnPropertyNames(content.includes('"profiles"') ? loaded.profiles : loaded)).toContain(
        "__proto__",
      );
      expect(config.get("retained")).toBeUndefined();
      config.set("updated", true);

      expect(JSON.parse(readFileSync(path, "utf8"))).toEqual({ ...expected, updated: true });
      expect(new ConfigManager(path, defaults).getAll()).toEqual({ ...expected, updated: true });
    },
  );

  test("persists prototype-sensitive keys supplied through set", () => {
    const { path } = fixture();
    const config = new ConfigManager<Record<string, unknown>>(path, {});

    config.set("__proto__", { retained: true });

    expect(Object.hasOwn(config.getAll(), "__proto__")).toBe(true);
    expect(config.get("retained")).toBeUndefined();
    expect(JSON.parse(readFileSync(path, "utf8"))).toEqual(JSON.parse('{"__proto__":{"retained":true}}'));
    expect(new ConfigManager<Record<string, unknown>>(path, {}).get("__proto__")).toEqual({ retained: true });
  });

  test("preserves mixed JSON formatting when changing nested values and clearing arrays", () => {
    const { path } = fixture();
    const content = `{
  "release": { "build": ["bun", "run", "build"], "push": true },
  "lastStone": { "commit": "before", "date": "yesterday" },
  "stones": [
    "0001-first",
    "0002-second"
  ]
}
`;
    writeFileSync(path, content);
    const config = new ConfigManager(path, { lastStone: { commit: "", date: "" }, stones: [] as string[] });

    config.set("stones", []);
    config.set("lastStone", { commit: "after", date: "today" });

    expect(readFileSync(path, "utf8")).toBe(
      content
        .replace('[\n    "0001-first",\n    "0002-second"\n  ]', "[]")
        .replace('"before"', '"after"')
        .replace('"yesterday"', '"today"'),
    );
  });

  test.each([
    '{"value":"before","nested":{"items":[1,2]}}',
    '{ "value": "before", "nested": { "items": [1, 2] } }\n',
    '{\r\n\t"value": "before",\r\n\t"nested": { "items": [1, 2] }\r\n}\r\n',
    '{\n    "value": "before",\n    "nested": { "items": [1, 2] }\n}\n\n',
  ])("preserves whitespace and line endings in %j", (content) => {
    const { path } = fixture();
    writeFileSync(path, content);

    new ConfigManager(path, { value: "default" }).set("value", "after");

    expect(readFileSync(path, "utf8")).toBe(content.replace('"before"', '"after"'));
  });

  test("preserves escaped keys, strings and numeric spelling during an unrelated update", () => {
    const { path } = fixture();
    const content = String.raw`{"\u0076alue":"before","text":"a \"quote\", } and \\ slash","number":1e2}`;
    writeFileSync(path, content);

    new ConfigManager(path, { value: "default" }).set("value", "after");

    expect(readFileSync(path, "utf8")).toBe(content.replace('"before"', '"after"'));
  });

  test("retains existing entries when adding defaults and deleting properties", () => {
    const { path } = fixture();
    writeFileSync(path, '{\n\t"nested": { "items": [1, 2] },\n\t"obsolete": true\n}\n');
    const config = new ConfigManager<{ enabled: boolean; obsolete?: boolean }>(path, { enabled: false });

    config.delete("obsolete");

    expect(readFileSync(path, "utf8")).toBe('{\n\t"nested": { "items": [1, 2] },\n\t"enabled": false\n}\n');
    config.save();
    expect(readFileSync(path, "utf8")).toBe('{\n\t"nested": { "items": [1, 2] },\n\t"enabled": false\n}\n');
  });

  test.each(["{broken", "[]"])("strict configs refuse to serve or overwrite invalid content %s", (content) => {
    const { path } = fixture();
    writeFileSync(path, content);
    const config = new ConfigManager(path, { value: "default" }, { strict: true });

    expect(config.failure?.message).toStartWith(`Cannot read config at ${path}: `);
    expect(config.failure).toBeInstanceOf(Exit);
    expect(config.failure).toMatchObject({ _tag: "ConfigError", exitCode: 1, hint: "Repair the file and try again" });
    expect(config.failure?.cause).toBeInstanceOf(Error);
    expect(() => config.get("value")).toThrow(`Cannot read config at ${path}: `);
    expect(() => config.getAll()).toThrow(`Cannot read config at ${path}: `);
    expect(() => config.set("value", "changed")).toThrow(`Cannot read config at ${path}: `);
    expect(() => config.save({ value: "changed" })).toThrow(`Cannot read config at ${path}: `);
    expect(readFileSync(path, "utf8")).toBe(content);
  });

  test("strict configs report what parse rejects and use defaults only when the file is missing", () => {
    const { path } = fixture();
    const parse = (config: { value: string }) => {
      if (config.value !== "valid") throw new Error("value must be valid");
      return config;
    };

    const missing = new ConfigManager(path, { value: "default" }, { parse, strict: true });
    expect(missing.failure).toBeUndefined();
    expect(missing.get("value")).toBe("default");
    writeFileSync(path, '{"value":"other"}');
    expect(new ConfigManager(path, { value: "default" }, { parse, strict: true }).failure?.message).toBe(
      `Cannot read config at ${path}: value must be valid`,
    );
  });

  test("parse receives the merged config and its result is held without saving", () => {
    const { path } = fixture();
    const content = '{"directory":"relative"}';
    writeFileSync(path, content);
    const config = new ConfigManager(
      path,
      { directory: "", enabled: true },
      { parse: (loaded) => ({ ...loaded, directory: `/base/${loaded.directory}` }) },
    );

    expect(config.getAll()).toEqual({ directory: "/base/relative", enabled: true });
    expect(readFileSync(path, "utf8")).toBe(content);
  });

  test("set and delete change only their key in the current file, keeping a concurrent writer's changes", () => {
    const { path } = fixture();
    writeFileSync(path, '{"first":"a","second":"b","third":"c"}');
    const defaults = { first: "", second: "", third: "" as string | undefined };
    const stale = new ConfigManager(path, defaults);
    new ConfigManager(path, defaults).set("second", "concurrent");

    stale.set("first", "stale writer");
    stale.delete("third");

    expect(JSON.parse(readFileSync(path, "utf8"))).toEqual({ first: "stale writer", second: "concurrent" });
  });

  test.each([
    { case: "with no lock left behind", staleLock: false },
    { case: "after a process died holding the lock", staleLock: true },
  ])("concurrent processes setting different keys keep every key $case", async ({ staleLock }) => {
    const { path, root } = fixture();
    if (staleLock) {
      writeFileSync(`${path}.lock`, "dead");
      utimesSync(`${path}.lock`, LONG_AGO, LONG_AGO);
    }
    const writers = Array.from({ length: CONCURRENT_WRITERS }, (_, writer) =>
      Bun.spawn([process.execPath, CONFIG_WRITER, path, `w${writer}`, String(KEYS_PER_WRITER)], { stderr: "pipe" }),
    );

    const results = await Promise.all(
      writers.map(async (writer) => ({
        stderr: await new Response(writer.stderr).text(),
        exitCode: await writer.exited,
      })),
    );

    expect(results).toEqual(writers.map(() => ({ exitCode: 0, stderr: "" })));
    expect(Object.keys(JSON.parse(readFileSync(path, "utf8")))).toHaveLength(CONCURRENT_WRITERS * KEYS_PER_WRITER);
    expect(readdirSync(root)).toEqual(["config.json"]);
  });

  test("saves while another process keeps replacing the file", async () => {
    const { path } = fixture();
    writeFileSync(path, '{"value":"before"}');
    const config = new ConfigManager(path, { value: "default" });
    const replacer = Bun.spawn([process.execPath, CONFIG_REPLACER, path], { stdout: "pipe" });

    try {
      await replacer.stdout.getReader().read();
      for (let save = 0; save < SAVES_DURING_REPLACEMENT; save += 1) config.set("value", `after ${save}`);
      expect(replacer.exitCode).toBeNull();
    } finally {
      replacer.kill();
      await replacer.exited;
    }
  });

  test.each([
    { case: "its directory cannot be created", file: join("missing", "config.json") },
    { case: "its directory is read-only", content: "{}", file: "config.json" },
  ])("a config that cannot be saved because $case fails with a ConfigError naming the path", ({ content, file }) => {
    const { root } = fixture();
    const path = join(root, file);
    if (content !== undefined) writeFileSync(path, content);
    chmodSync(root, READ_ONLY_DIRECTORY_MODE);
    const config = new ConfigManager(path, { value: "default" });

    try {
      for (const failure of [caught(() => config.set("value", "after")), caught(() => config.save())]) {
        expect(failure).toBeInstanceOf(Exit);
        expect(failure).toMatchObject({ _tag: "ConfigError", exitCode: 1 });
        expect((failure as Exit).message).toStartWith(`Cannot save config at ${path}: `);
      }
    } finally {
      chmodSync(root, WRITABLE_DIRECTORY_MODE);
    }
  });

  test("set leaves values that parse transformed as they are on disk", () => {
    const { path } = fixture();
    writeFileSync(path, '{"directory":"relative","enabled":true}');
    const config = new ConfigManager(
      path,
      { directory: "", enabled: true },
      { parse: (loaded) => ({ ...loaded, directory: `/base/${loaded.directory}` }) },
    );

    config.set("enabled", false);

    expect(JSON.parse(readFileSync(path, "utf8"))).toEqual({ directory: "relative", enabled: false });
    expect(config.get("directory")).toBe("/base/relative");
  });

  test("set refuses to overwrite a file that became unreadable after loading", () => {
    const { path } = fixture();
    writeFileSync(path, '{"value":"before"}');
    const config = new ConfigManager(path, { value: "default" });
    writeFileSync(path, "{broken");

    const failure = caught(() => config.set("value", "after"));

    expect(failure).toBeInstanceOf(Exit);
    expect(failure).toMatchObject({
      _tag: "ConfigError",
      exitCode: 1,
      hint: "Repair the file and try again",
      message: `Cannot overwrite unreadable config at ${path}`,
    });
    expect(readFileSync(path, "utf8")).toBe("{broken");
  });

  test("reads the file on first use rather than on construction", () => {
    const { path } = fixture();
    const config = new ConfigManager(path, { value: "default" });
    const strict = new ConfigManager(path, { value: "default" }, { strict: true });

    writeFileSync(path, '{"value":"written later"}');

    expect(config.get("value")).toBe("written later");
    expect(strict.failure).toBeUndefined();
    expect(strict.getAll()).toEqual({ value: "written later" });
  });

  test("a CLI with a corrupt config warns only when a command reads it, and on stderr", () => {
    const { path } = fixture();
    writeFileSync(path, "{broken");
    const env = { R5N_CORE_DEMO_CONFIG: path };
    const warning = `Config file corrupted at ${path}. Using defaults.`;

    expect(demo(["--help"], env)).toMatchObject({ exitCode: 0, stderr: "" });
    expect(demo(["plain"], env)).toMatchObject({ exitCode: 0, stderr: "", stdout: "plain output\n" });

    const json = demo(["greet", "Ada", "--json"], env);
    expect(json).toMatchObject({ exitCode: 0, stdout: jsonDocument({ message: "Hello, Ada" }) });
    expect(json.stderr).toContain(warning);

    const text = demo(["greet", "Ada"], env);
    expect(text.stderr).toContain(warning);
    expect(text.stdout).not.toContain("corrupted");
  });

  test("new config files end with a newline", () => {
    const { path } = fixture();

    new ConfigManager(path, { enabled: true }).save();

    expect(readFileSync(path, "utf8")).toBe('{\n  "enabled": true\n}\n');
  });
});
