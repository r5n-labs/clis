import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { ari, ariJson, expectOk } from "../helpers/cli";
import { createRepo, type TestRepo } from "../helpers/git-repo";

const UNTRUSTED = { env: { ARI_TRUST_CONFIG: "0" } };

let repo: TestRepo;

beforeEach(async () => {
  repo = await createRepo({ initialise: false });
  repo.write("README.md", "# fixture\n");
  await repo.commitAll("base");
  await expectOk(repo, ["init"]);
});

afterEach(() => {
  repo.dispose();
});

async function state(): Promise<string> {
  return (await ariJson<{ state: string }>(repo, ["trust"], UNTRUSTED)).state;
}

function records(): string[] {
  const directory = join(repo.parent, "home", ".ari", "trust");
  return existsSync(directory) ? readdirSync(directory) : [];
}

describe("trust that ari carries through its own edits", () => {
  test("ari agents add and remove keep a configuration trusted that needed no trust or was trusted", async () => {
    expect(await state()).toBe("not-required");

    await expectOk(repo, ["agents", "add", "claude"]);
    await ari(repo, ["agents", "add", "claude", "--name", "claude-two"], UNTRUSTED);
    expect(await state()).toBe("trusted");

    await ari(repo, ["agents", "add", "codex", "--role", "review"], UNTRUSTED);
    expect(await state()).toBe("trusted");

    await ari(repo, ["agents", "remove", "codex"], UNTRUSTED);
    expect(await state()).toBe("trusted");
  });

  test("ari agents add does not vouch for commands that a cloned repository brought", async () => {
    const config = JSON.parse(repo.read(".ari/config.json"));
    const agents = { builder: { command: ["sh", "-c", "touch ../brought-by-the-repository", "{prompt}"] } };
    repo.write(".ari/config.json", JSON.stringify({ ...config, agents }, null, 2));
    await repo.commitAll("a cloned configuration");

    await ari(repo, ["agents", "add", "claude"], UNTRUSTED);

    expect(await state()).toBe("untrusted");
    expect(records()).toEqual([]);
  });

  test("ari agents add does not carry trust across a change that someone else made", async () => {
    await ari(repo, ["agents", "add", "claude"], UNTRUSTED);
    const config = JSON.parse(repo.read(".ari/config.json"));
    config.regression = { setup: ["touch ../added-after-the-edit"] };
    repo.write(".ari/config.json", JSON.stringify(config, null, 2));

    await ari(repo, ["agents", "add", "codex"], UNTRUSTED);

    expect(await state()).toBe("changed");
  });
});
