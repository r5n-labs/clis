import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { parseConfig } from "../../src/domain/config";
import { collectArgusEvidence } from "../../src/services/review/argus-evidence";
import { grantTrust, trustStatus } from "../../src/services/trust/status";
import { argusReport, type FakeArgus, fakeArgus } from "../helpers/argus";
import { createRepo, type TestRepo } from "../helpers/git-repo";

let repo: TestRepo;
let fake: FakeArgus;
let configPath: string;
let savedHome: string | undefined;
let savedTrust: string | undefined;

beforeEach(async () => {
  repo = await createRepo();
  savedHome = process.env.HOME;
  savedTrust = process.env.ARI_TRUST_CONFIG;
  process.env.HOME = join(repo.parent, "home");
  process.env.ARI_TRUST_CONFIG = "0";
  configPath = join(repo.parent, "argus-state", "config.json");
  mkdirSync(dirname(configPath), { recursive: true });
  writeFileSync(configPath, "{}\n");
  fake = fakeArgus(repo.parent);
  fake.respond(argusReport(repo.root, [{ path: "src/a.ts" }]));
});

afterEach(() => {
  if (savedHome === undefined) delete process.env.HOME;
  else process.env.HOME = savedHome;
  if (savedTrust === undefined) delete process.env.ARI_TRUST_CONFIG;
  else process.env.ARI_TRUST_CONFIG = savedTrust;
  repo.dispose();
});

describe("collectArgusEvidence", () => {
  const config = () => parseConfig({ review: { argus: { command: [fake.command], config: configPath } } });
  const collect = (explicit: boolean) => {
    const settings = config();
    if (settings.review.argus === undefined) throw new Error("The fixture configures review.argus");
    return collectArgusEvidence({
      argus: settings.review.argus,
      base: "HEAD",
      changedFiles: ["src/a.ts"],
      config: settings,
      explicit,
      root: repo.root,
    });
  };

  test.each([false, true])("starts nothing for a configuration that nobody trusts (explicit: %p)", async (explicit) => {
    await expect(collect(explicit)).rejects.toMatchObject({ _tag: "ConfigNotTrusted" });

    expect(fake.calls()).toEqual([]);
  });

  test("starts argus once the configuration is trusted", async () => {
    grantTrust(repo.root, config(), trustStatus(repo.root, config()));

    const found = await collect(false);

    expect(found.candidates).toHaveLength(1);
    expect(fake.calls()).toHaveLength(1);
  });
});
