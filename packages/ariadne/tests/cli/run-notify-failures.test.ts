import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { expectOk } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { alive } from "../helpers/process";
import {
  appendingNotifier,
  eventsFile,
  type NotifySettings,
  notifyEvents,
  notifyLog,
  runEvents,
  setNotify,
  taskEvents,
} from "../helpers/run-notify";
import {
  basicContract,
  queueAgent,
  readyTasks,
  runAll,
  runDirectory,
  taskOf,
  WRITE_OWN_FILE,
} from "../helpers/run-queue";

const PRIVATE_FILE_MODE = 0o600;
const PRIVATE_DIRECTORY_MODE = 0o700;
const MODE_BITS = 0o777;
const UNTRUSTED = { ARI_TRUST_CONFIG: "0" };
const CHANGED_PACK = [
  "name: extra",
  "description: A pack that the launch checkout gains during the run",
  "stages:",
  "  - name: implement",
  "    instruction: Implement it.",
  "    gates:",
  "      - { kind: command, run: echo extra }",
  "",
].join("\n");

const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n" }));

function fixture(name: string): string {
  return join(repo.parent, name);
}

function lines(path: string): string[] {
  return existsSync(path) ? readFileSync(path, "utf8").split("\n").filter(Boolean) : [];
}

async function queueWithNotify(notify: NotifySettings, agentScript = WRITE_OWN_FILE): Promise<void> {
  queueAgent(repo, agentScript);
  setNotify(repo, notify);
  await repo.commitAll("agent and notify");
  await readyTasks(repo, [basicContract("a")]);
}

describe("the run.notify process", () => {
  test("runs in the main checkout with the event on stdin and only the named variables, in a group that is reaped, with its output only in notify.log", async () => {
    const script = [
      `pwd >> '${fixture("cwd.log")}'`,
      `env > '${fixture("env.log")}'`,
      "echo notifier-out",
      "echo notifier-err >&2",
      `sleep 300 > /dev/null 2>&1 & echo $! >> '${fixture("background.log")}'`,
    ].join("; ");
    await queueWithNotify({ command: appendingNotifier(repo, script), env: ["NOTIFY_TOKEN"] });

    const { exitCode, report, stderr } = await runAll(repo, {
      env: { NOTIFY_TOKEN: "named-value", UNNAMED_TOKEN: "unnamed-value" },
    });

    expect(exitCode).toBe(0);
    expect(notifyEvents(repo).map((event) => event.kind)).toEqual(["task", "run"]);
    expect(lines(fixture("cwd.log"))).toEqual([repo.root, repo.root]);
    const environment = readFileSync(fixture("env.log"), "utf8");
    expect(environment).toContain("NOTIFY_TOKEN=named-value");
    expect(environment).not.toContain("UNNAMED_TOKEN");
    expect(environment).not.toContain("ARI_RUN=");
    const background = lines(fixture("background.log")).map(Number);
    expect(background).toHaveLength(2);
    for (const pid of background) expect(alive(pid)).toBe(false);
    const log = notifyLog(repo, report.run);
    const text = readFileSync(log, "utf8");
    expect(text.match(/^notifier-out$/gm)).toHaveLength(2);
    expect(text.match(/^notifier-err$/gm)).toHaveLength(2);
    expect(text).toContain("task a integrated");
    expect(text).toContain("run finished");
    expect(statSync(log).mode & MODE_BITS).toBe(PRIVATE_FILE_MODE);
    expect(statSync(join(runDirectory(repo), "logs", report.run)).mode & MODE_BITS).toBe(PRIVATE_DIRECTORY_MODE);
    expect(stderr).not.toContain("notifier-err");
    const turns = join(runDirectory(repo), "turns", `${report.run}.jsonl`);
    const launches = lines(turns)
      .map((line) => JSON.parse(line) as { type: string; task: string; command?: string[] })
      .filter((line) => line.type === "launch");
    expect(launches.map((line) => line.task)).toEqual(["a"]);
    expect(readdirSync(join(runDirectory(repo), "logs", report.run)).sort()).toEqual(["a-1.log", "notify.log"]);
  });

  test.each<[string, NotifySettings, RegExp]>([
    [
      "a command that fails",
      { command: ["sh", "-c", "cat > /dev/null; exit 3"] },
      /^run\.notify exited 3; its output is in .*notify\.log$/,
    ],
    [
      "a command that does not end in time",
      { command: ["sh", "-c", "sleep 30"], timeoutSeconds: 1 },
      /^run\.notify did not end within 1 s and was stopped; its output is in .*notify\.log$/,
    ],
    [
      "a command that cannot start",
      { command: [join("/nonexistent", "notifier")] },
      /^run\.notify could not start: \/nonexistent\/notifier; Fix run\.notify\.command in \.ari\/config\.json$/,
    ],
  ])("adds one warning for %s and changes no outcome, state or exit code", async (_label, notify, warning) => {
    await queueWithNotify(notify);

    const { exitCode, report } = await runAll(repo);

    expect(exitCode).toBe(0);
    expect(report.state).toBe("finished");
    expect(taskOf(report, "a").outcome).toBe("integrated");
    expect(report.warnings).toHaveLength(1);
    expect(report.warnings[0]).toMatch(warning);
  });

  test("adds one warning when the commands of the launch checkout changed, without asking, and changes nothing else", async () => {
    const packs = join(repo.root, ".ari", "packs");
    const change = `mkdir -p '${packs}' && printf '%s' '${CHANGED_PACK}' > '${join(packs, "extra.yaml")}'`;
    await queueWithNotify({ command: appendingNotifier(repo) }, `${change}; ${WRITE_OWN_FILE}`);
    await expectOk(repo, ["approve", "--config", "--yes"]);

    const { exitCode, report } = await runAll(repo, { env: UNTRUSTED });

    expect(exitCode).toBe(0);
    expect(report.state).toBe("finished");
    expect(taskOf(report, "a").outcome).toBe("integrated");
    expect(report.warnings).toEqual([
      "run.notify did not run: Cannot run the notify command: the commands in .ari are not trusted on this machine; A person reviews them with 'ari approve --config' and trusts them with 'ari approve --config --yes'",
    ]);
    expect(existsSync(eventsFile(repo))).toBe(false);
    expect(taskEvents(notifyEvents(repo))).toEqual([]);
    expect(runEvents(notifyEvents(repo))).toEqual([]);
  });
});
