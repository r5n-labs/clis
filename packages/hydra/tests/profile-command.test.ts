import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { HydraConfig } from "../src/types";
import {
  addDownload,
  addRunner,
  cleanupFleets,
  FAILURE,
  type Fleet,
  fixture,
  run,
  SUCCESS,
  USAGE,
} from "./helpers/runner-fleet";

const URL = "https://github.com/owner/repo";
const OTHER_URL = "https://github.com/example/other";

afterEach(cleanupFleets);

function saved(f: Fleet): HydraConfig {
  return JSON.parse(readFileSync(f.configPath, "utf8")) as HydraConfig;
}

function withOther(f: Fleet, url = OTHER_URL): void {
  f.config.profiles.other = { ...f.profile, directory: join(f.root, "other"), name: "other", url };
  writeFileSync(f.configPath, JSON.stringify(f.config));
}

function errorTag(stdout: string): string | undefined {
  return (JSON.parse(stdout) as { error?: { _tag?: string } }).error?._tag;
}

describe("hydra profile", () => {
  test("lists every profile in the document profile list printed", async () => {
    const f = fixture();
    withOther(f);

    const result = await run(f, ["profile", "--json"]);

    expect(result.exitCode).toBe(SUCCESS);
    const document = JSON.parse(result.stdout);
    expect(Object.keys(document).sort()).toEqual(["defaultProfile", "profiles"]);
    expect(document.defaultProfile).toBe("default");
    expect(document.profiles.map(({ name }: { name: string }) => name)).toEqual(["default", "other"]);
    expect(document.profiles[0]).toMatchObject({ default: true, provider: "github", runners: 0, running: 0 });
    expect(result.stderr).not.toContain(OTHER_URL);
    expect(result.stderr).not.toContain("profile(s)");
  });

  test("shows one profile in the same shape", async () => {
    const f = fixture();
    withOther(f);

    const json = await run(f, ["profile", "other", "--json"]);
    const text = await run(f, ["profile", "other"]);

    expect(json.exitCode).toBe(SUCCESS);
    expect(JSON.parse(json.stdout)).toMatchObject({
      defaultProfile: "default",
      profiles: [{ default: false, name: "other", url: OTHER_URL }],
    });
    expect(text.exitCode).toBe(SUCCESS);
    expect(text.output).toContain(OTHER_URL);
    expect(text.output).not.toContain(f.profile.url);
  });

  test("--default makes the named profile the default", async () => {
    const f = fixture();
    withOther(f);

    const first = await run(f, ["profile", "other", "--default", "--json"]);
    const again = await run(f, ["profile", "other", "--default", "--json"]);

    expect(first.exitCode).toBe(SUCCESS);
    expect(JSON.parse(first.stdout)).toEqual({ changed: true, defaultProfile: "other" });
    expect(JSON.parse(again.stdout)).toEqual({ changed: false, defaultProfile: "other" });
    expect(saved(f).defaultProfile).toBe("other");
  });

  test("--remove needs --yes without a terminal, then removes the profile and its runners", async () => {
    const f = fixture();
    addDownload(f.root);
    withOther(f, f.profile.url);
    const directory = addRunner(f, "other-1", "other");
    const original = readFileSync(f.configPath, "utf8");

    const refused = await run(f, ["profile", "other", "--remove"]);

    expect(refused.exitCode).toBe(USAGE);
    expect(refused.output).toContain("Runner removal requires confirmation");
    expect(readFileSync(f.configPath, "utf8")).toBe(original);

    const removed = await run(f, ["profile", "other", "--remove", "--yes", "--json"]);

    expect(removed.exitCode).toBe(SUCCESS);
    expect(JSON.parse(removed.stdout)).toEqual({ profile: "other", removed: true, runners: ["other-1"] });
    expect(Object.keys(saved(f).profiles)).toEqual(["default"]);
    expect(saved(f).runners).toEqual([]);
    expect(existsSync(directory)).toBe(false);
  });

  test.each([
    { argv: ["profile", "other", "--default", "--remove"], message: "Pass either --default or --remove, not both" },
    { argv: ["profile", "other", "--yes"], message: "--yes needs --remove" },
    { argv: ["profile", "other", "--default", "--yes"], message: "--yes needs --remove" },
    { argv: ["profile", "--default"], message: "--default needs a profile name" },
    { argv: ["profile", "--remove", "--yes"], message: "--remove needs a profile name" },
  ])("$argv exits 2 and changes nothing", async ({ argv, message }) => {
    const f = fixture();
    withOther(f);
    const original = readFileSync(f.configPath, "utf8");

    const result = await run(f, argv);

    expect(result.exitCode).toBe(USAGE);
    expect(result.output).toContain(message);
    expect(readFileSync(f.configPath, "utf8")).toBe(original);
  });
});

describe("profile names and hydra init", () => {
  test("init without --profile names the new profile main and makes it the default of a new home", async () => {
    const f = fixture();
    rmSync(f.configPath);

    const result = await run(f, ["init", URL, "--json"]);

    expect(result.exitCode).toBe(SUCCESS);
    expect(JSON.parse(result.stdout)).toMatchObject({ created: true, profile: "main" });
    expect(Object.keys(saved(f).profiles)).toEqual(["main"]);
    expect(saved(f).defaultProfile).toBe("main");
  });

  test.each(["list", "remove", "default"])(
    "init refuses the profile name %s, also with --force over an existing profile",
    async (name) => {
      const f = fixture();
      f.config.profiles[name] = f.profile;
      writeFileSync(f.configPath, JSON.stringify(f.config));
      const original = readFileSync(f.configPath, "utf8");

      const plain = await run(f, ["init", URL, "--profile", name]);
      const forced = await run(f, ["init", URL, "--profile", name, "--force", "--json"]);

      for (const result of [plain, forced]) {
        expect(result.exitCode).toBe(USAGE);
        expect(result.output).toContain(`The profile name "${name}" is reserved`);
      }
      expect(errorTag(forced.stdout)).toBe("UsageError");
      expect(readFileSync(f.configPath, "utf8")).toBe(original);
    },
  );

  test("an existing profile named default keeps working except through hydra profile default", async () => {
    const f = fixture();
    withOther(f);

    const listed = await run(f, ["profile", "--json"]);
    const shown = await run(f, ["profile", "default", "--json"]);
    const status = await run(f, ["status", "--json"]);
    const madeDefault = await run(f, ["profile", "--default", "default", "--json"]);

    expect(listed.exitCode).toBe(SUCCESS);
    expect(JSON.parse(listed.stdout).profiles.map(({ name }: { name: string }) => name)).toContain("default");
    expect(shown.exitCode).toBe(USAGE);
    expect(errorTag(shown.stdout)).toBe("RetiredCommand");
    expect(status.exitCode).toBe(SUCCESS);
    expect(madeDefault.exitCode).toBe(SUCCESS);
    expect(JSON.parse(madeDefault.stdout)).toEqual({ changed: false, defaultProfile: "default" });
  });

  test("hydra profile --remove default --yes reaches a profile named default", async () => {
    const f = fixture();
    withOther(f);

    const retired = await run(f, ["profile", "default", "--remove", "--yes", "--json"]);
    const removed = await run(f, ["profile", "--remove", "default", "--yes", "--json"]);

    expect(retired.exitCode).toBe(USAGE);
    expect(errorTag(retired.stdout)).toBe("RetiredCommand");
    expect(removed.exitCode).toBe(SUCCESS);
    expect(JSON.parse(removed.stdout)).toEqual({ profile: "default", removed: true, runners: [] });
    expect(Object.keys(saved(f).profiles)).toEqual(["other"]);
    expect(saved(f).defaultProfile).toBe("other");
  });

  test("the --remove consent hint names a form that reaches a profile named default", async () => {
    const f = fixture();
    addDownload(f.root);
    withOther(f);
    addRunner(f, "runner-1");

    const refused = await run(f, ["profile", "--remove", "default"]);
    const hinted = /hydra (profile [^\n]* --yes)/.exec(refused.output)?.[1]?.split(" ") ?? [];
    const removed = await run(f, [...hinted, "--json"]);

    expect(refused.exitCode).toBe(USAGE);
    expect(hinted).toEqual(["profile", "--remove", "default", "--yes"]);
    expect(removed.exitCode).toBe(SUCCESS);
    expect(JSON.parse(removed.stdout)).toEqual({ profile: "default", removed: true, runners: ["runner-1"] });
  });

  test("an unknown profile exits 1 and names the known ones", async () => {
    const f = fixture();
    withOther(f);

    const result = await run(f, ["profile", "nope"]);

    expect(result.exitCode).toBe(FAILURE);
    expect(result.output).toContain('Profile "nope" not found');
    expect(result.output).toContain("Known profiles: default, other");
  });
});
