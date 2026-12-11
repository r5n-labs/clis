import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { designWriter, featureContract, PASS_VERDICT, standInReviewer } from "../helpers/run";
import { appendingNotifier, eventsFile, notifyEvents, runEvents, setNotify, taskEvents } from "../helpers/run-notify";
import { basicContract, type QueueReport, readyTasks, taskOf } from "../helpers/run-queue";
import { finished, fixtureFile, startWorkers, workersAgent } from "../helpers/workers";

const RUN_TIMEOUT_MS = 120_000;
const AGENT_POLLS = 300;

const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n" }));

function awaitEvents(): string {
  const events = eventsFile(repo);
  const both = `grep -q '"outcome":"waiting"' '${events}' 2>/dev/null && grep -q '"outcome":"blocked"' '${events}'`;
  return `n=0; until ${both} || [ $n -ge ${AGENT_POLLS} ]; do sleep 0.1; n=$((n+1)); done; if ${both}; then : > '${fixtureFile(repo, "e-saw-both")}'; fi`;
}

describe("ari run --all --workers 2 with run.notify", () => {
  test(
    "sends each event while another worker's agent still runs, once, and the run's end last",
    async () => {
      workersAgent(
        repo,
        [
          "started",
          'case "$id" in',
          `  d) case "$1" in *"Current stage: design."*) ${designWriter('"$id"')} ;; *) write_own ;; esac ;;`,
          `  e) ${awaitEvents()}; write_own ;;`,
          '  h) ari task h --block "Which API?" ;;',
          "  *) write_own ;;",
          "esac",
          "ended",
        ].join("\n"),
      );
      standInReviewer(repo, `echo '${PASS_VERDICT}'`);
      setNotify(repo, { command: appendingNotifier(repo) });
      await repo.commitAll("agents");
      await readyTasks(repo, [
        featureContract({ scope: ["d/**"], title: "d" }),
        basicContract("e"),
        basicContract("h"),
      ]);

      const result = await finished(startWorkers(repo, ["--workers", "2", "--json"]));

      expect(result.exitCode).toBe(1);
      const report = JSON.parse(result.stdout) as QueueReport;
      expect(taskOf(report, "e").outcome).toBe("integrated");
      expect(existsSync(fixtureFile(repo, "e-saw-both"))).toBe(true);
      const events = notifyEvents(repo);
      const outcomes = taskEvents(events).map((task) => `${task.id} ${task.outcome}`);
      expect(outcomes.toSorted()).toEqual(["d waiting", "e integrated", "h blocked"]);
      expect(outcomes.at(-1)).toBe("e integrated");
      expect(runEvents(events)).toHaveLength(1);
      expect(events.at(-1)?.kind).toBe("run");
      expect(new Set(events.map((event) => event.run))).toEqual(new Set([report.run]));
    },
    RUN_TIMEOUT_MS,
  );
});
