import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { ariJson, expectOk } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { appendingNotifier, notifyEvents, setNotify } from "../helpers/run-notify";
import { basicContract, queueAgent, readyTasks, runAll, runAllRefused, runDirectory } from "../helpers/run-queue";

type TrustReport = { state: string; commands: { source: string; command: string; environment: string | null }[] };

const UNTRUSTED = { ARI_TRUST_CONFIG: "0" };

const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n" }));

async function trustStatus(): Promise<TrustReport> {
  return ariJson<TrustReport>(repo, ["approve", "--config"], { env: UNTRUSTED });
}

describe("run.notify and the trust record", () => {
  test("refuses before the run takes its lock while run.notify is untrusted, lists it with its environment, and runs it once trusted", async () => {
    queueAgent(repo, 'mkdir -p "$id" && echo done > "$id/file.txt"');
    await repo.commitAll("agent");
    await readyTasks(repo, [basicContract("a")]);
    await expectOk(repo, ["approve", "--config", "--yes"]);
    setNotify(repo, { command: appendingNotifier(repo), env: ["NOTIFY_TOKEN"] });
    await repo.commitAll("notify");

    const refused = await runAllRefused(repo, UNTRUSTED);

    expect(refused.exitCode).toBe(1);
    expect(refused.error._tag).toBe("ConfigNotTrusted");
    expect(existsSync(join(runDirectory(repo), "lock.json"))).toBe(false);
    expect(existsSync(join(runDirectory(repo), "reports"))).toBe(false);
    const status = await trustStatus();
    expect(status.state).toBe("changed");
    expect(status.commands.find((command) => command.source === "run.notify")).toEqual({
      command: `sh -c "cat >> '${join(repo.parent, "notify-events.log")}'"`,
      environment: "the base set of variables only and NOTIFY_TOKEN",
      source: "run.notify",
    });

    await expectOk(repo, ["approve", "--config", "--yes"]);
    const trusted = await runAll(repo, { env: UNTRUSTED });

    expect(trusted.exitCode).toBe(0);
    expect(notifyEvents(repo).map((event) => event.kind)).toEqual(["task", "run"]);

    setNotify(repo, { command: appendingNotifier(repo, "true"), env: ["NOTIFY_TOKEN"] });
    await repo.commitAll("another notify command");
    const changed = await runAllRefused(repo, UNTRUSTED);

    expect(changed.error._tag).toBe("ConfigNotTrusted");
    expect((await trustStatus()).state).toBe("changed");
  });
});
