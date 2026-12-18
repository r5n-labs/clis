import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { emptyOutbox, readOutbox, writeOutbox } from "../../src/services/run-notify/outbox";
import { notifyOutboxPath, pathsUnder, type RunPaths } from "../../src/services/run-queue/paths";
import { watchLoop } from "../../src/services/run-watch/loop";
import { fakeWatch, reportPass, STOPPED } from "../helpers/run-watch";

const PACKAGE = join(import.meta.dir, "..", "..");
const ROOT = join(PACKAGE, "..", "..");
const RUN = "20261211T100000000Z";
const DELIVERED = 3;
const CAUSE_IN_PARENTHESES = /\(.*\)/;

function read(...path: string[]): string {
  return readFileSync(join(...path), "utf8");
}

function section(text: string, heading: string): string {
  const start = text.indexOf(`\n${heading}\n`);
  if (start === -1) throw new Error(`no section ${heading}`);
  const level = heading.split(" ")[0] ?? "";
  const rest = text.slice(start + heading.length + 2);
  const next = rest.search(new RegExp(`\\n#{1,${level.length}} `));
  return next === -1 ? rest : rest.slice(0, next);
}

function templated(text: string, path: string): string {
  return text.replace(path, "<path>").replace(CAUSE_IN_PARENTHESES, "(<cause>)");
}

describe("the documentation of the notification queue", () => {
  let parent = "";
  let paths: RunPaths;

  beforeEach(() => {
    parent = realpathSync(mkdtempSync(join(tmpdir(), "ari-notify-docs-")));
    paths = pathsUnder(join(parent, "git"), parent);
  });

  afterEach(() => {
    rmSync(parent, { force: true, recursive: true });
  });

  test("the reference states the key, the announced outcomes, the schedule, the guarantee and the watch's delivery", () => {
    const notifications = section(read(PACKAGE, "docs", "reference.md"), "#### Notifications");

    for (const text of [
      "The de-duplication key is (`outcome`, `stage`, `reason`, `action`), and for `unavailable` only (`outcome`, `stage`)",
      "`waiting`, `blocked`, `integration`, `leftover`, `unavailable`, `skipped` or `integrated`",
      "After a task's agent loop starts, its next entry is announced even when it equals the last event",
      "Events wait in `run/notify.json`, the queue of this clone, until they are delivered or replaced",
      "min(30 s × 2^(attempts−1), 1 h)",
      "it counts that attempt, records its time and run, moves the event to the end of the queue",
      "Nothing is dropped for its number of attempts or its age; a person who no longer wants the queued events deletes `notify.json`",
      "Delivery is at least once.",
      "`ari run --all --watch` delivers the due events itself",
      "seeds `delivered` from the newest earlier report whose run wrote a `notify.log`, with every announced entry of that report except `skipped`",
      "A run without `run.notify` reads and writes no `notify.json`.",
      "` (attempt <n>)` from the second attempt on",
    ]) {
      expect([text, notifications.includes(text)]).toEqual([text, true]);
    }
    for (const field of ["version", "delivered", "pending", "event", "attempts", "lastAttempt", "lastRun"]) {
      expect(notifications).toContain(`\`${field}\``);
    }
    expect(notifications).not.toContain("`skipped` is never announced");
    expect(notifications).toContain(
      "`lastRun` (the run whose send last failed, or `null` when it was never attempted or the watch's delivery made the last attempt)",
    );
  });

  test("the reference lists notify.json among the run state files and describes the watch's own delivery under lock.json", () => {
    const reference = read(PACKAGE, "docs", "reference.md");
    const state = section(reference, "#### Run state");
    const watching = section(reference, "#### Watching for new work");

    expect(state.split("\n").some((line) => line.startsWith("| `notify.json` |"))).toBe(true);
    expect(watching).toContain(
      "the watch publishes `lock.json` for its own process, only while no lock exists, live or dead; sends the due events in order until the first failure; writes `notify.json`; and removes `lock.json` again, also when it is interrupted",
    );
    expect(watching).toContain("Due notifications never start a pass");
    expect(watching).toContain("an event goes out at the first check after it is due");
    expect(watching).not.toContain("The watch itself takes no lock");
  });

  test("the warnings and the watch's lines in the reference are the ones ari writes", async () => {
    const reference = read(PACKAGE, "docs", "reference.md");
    mkdirSync(paths.run, { recursive: true });
    writeFileSync(notifyOutboxPath(paths), "{");
    const unreadable = readOutbox(paths, RUN).warning ?? "";
    rmSync(notifyOutboxPath(paths));
    mkdirSync(join(notifyOutboxPath(paths), "blocker"), { recursive: true });
    const unwritable = writeOutbox(paths, emptyOutbox()) ?? "";
    const fake = fakeWatch([reportPass()], { waits: 1 });
    const failure = { cause: "exit" as const, warning: "<warning>" };
    const deliveries = [
      { delivered: DELIVERED, failures: [] },
      { delivered: 0, failures: [failure] },
    ];
    fake.setNotificationsDue(() => true);
    fake.setDeliver(() => deliveries.shift() ?? null);
    await expect(watchLoop(fake.deps)).rejects.toBe(STOPPED);

    expect(reference).toContain(templated(unreadable, notifyOutboxPath(paths)));
    expect(reference).toContain(templated(unwritable, notifyOutboxPath(paths)));
    expect(fake.lines).toContain(`delivered ${DELIVERED} queued notification(s)`);
    expect(reference).toContain("`delivered <n> queued notification(s)`");
    expect(fake.lines).toContain("a queued notification was not delivered: <warning>");
    expect(reference).toContain("`a queued notification was not delivered: <warning>`");
    expect(reference).toContain(
      "`a queued notification was not delivered: <path> cannot be written (<cause>); the watch sends no queued notification until it can`",
    );
    expect(reference).toContain("`a queued notification was not delivered: <path> cannot be created (<cause>)`");
    expect(reference).toContain(
      "`a queued notification was not delivered: <path> cannot be removed (<cause>); the watch no longer holds it, so remove it by hand`",
    );
  });

  test("the documents state how long notify.json keeps keys, what an interrupt withdraws and what an outage costs", () => {
    const reference = read(PACKAGE, "docs", "reference.md");
    const notifications = section(read(PACKAGE, "docs", "design.md"), "### Notifications");
    const security = read(ROOT, "SECURITY.md");
    const readme = read(PACKAGE, "README.md");

    expect(reference).toContain(
      "a key stays until the task is `done` at the tip of `run.branch`, holds no lease and a run's report does not list it",
    );
    expect(reference).toContain(
      "A signal while the run's last send point is sending withdraws the run's own queued `run` event",
    );
    expect(reference).not.toContain(
      "`notify.json` holds the same text in the git directory until the event is delivered",
    );
    expect(notifications).toContain("each later run therefore tries every queued event once, one per send point");
    expect(notifications).toContain(
      "a signal while the run's last send point is sending withdraws the run's own queued `run` event",
    );
    expect(notifications).toContain(
      "the outcome, stage, reason and action of the last event delivered for each task until the task is done on the integration branch",
    );
    expect(notifications).not.toContain("an outage costs one short attempt per run");
    expect(notifications).not.toContain("keeps both, private, until the event is delivered");
    expect(security).toContain(
      "until a run ends while that task is done on the integration branch, holds no lease and is not in that run's report",
    );
    expect(security).toContain("so they outlast the run that integrates the task and stay until a later run ends");
    expect(readme).toContain("The next run sends it again at its first send point");
  });

  test("the design notes, the security policy and the README describe the guarantee and what notify.json stores", () => {
    const notifications = section(read(PACKAGE, "docs", "design.md"), "### Notifications");
    const design = read(PACKAGE, "docs", "design.md");
    const security = read(ROOT, "SECURITY.md");
    const readme = read(PACKAGE, "README.md");

    expect(notifications).toContain("Delivery is at least once.");
    expect(notifications).toContain("in (outcome, stage, reason, action), or in (outcome, stage) for `unavailable`");
    expect(notifications).toContain("`skipped` is announced like the other outcomes");
    expect(design).toContain("| `<git-common-dir>/ari/run/notify.json` |");
    expect(design).toContain("never holds the lock across passes and never takes over a dead one");
    expect(security).toContain("`<git-common-dir>/ari/run/notify.json` (mode 0600)");
    expect(security).toContain("To deliver every event at least once");
    expect(readme).toContain("Every event is delivered at least once");
    expect(readme).toContain("`.git/ari/run/notify.json`");
    expect(readme).not.toContain("the watch holds no lock and no lease");
    expect(readme).toContain(
      "never twice for a task whose outcome, stage, reason and action stay as they were, unless its agent loop ran again in between and it was not `unavailable`",
    );
  });
});
