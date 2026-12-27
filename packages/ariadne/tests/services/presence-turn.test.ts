import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { oneTouchAtATime, touchLockPath } from "../../src/services/presence/turn";
import type { PresenceMethod } from "../../src/services/presence/types";
import { acceptOverPipes, askedReasons, FIRST_ANSWER, propose, touchId } from "../helpers/approve-batch";
import { approvalAtPrompt } from "../helpers/approve-prompt";
import { ACCEPT, blockedTask, failure, taskRecord } from "../helpers/approve-tasks";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { HOLD_ACCEPT, HOLD_MARKER, rejectedWith } from "../helpers/presence";

const HOME_VARIABLE = "HOME";
const SAVED_HOME = process.env[HOME_VARIABLE];
const BUSY = "PresenceBusy";
const TOUCHES: PresenceMethod[] = ["key", "touch-id"];
const KEPT = "the trust record was kept";

const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n" }));

beforeEach(() => {
  process.env[HOME_VARIABLE] = join(repo.parent, "home");
});

afterEach(() => {
  if (SAVED_HOME === undefined) delete process.env[HOME_VARIABLE];
  else process.env[HOME_VARIABLE] = SAVED_HOME;
});

function lockFile(content: string): void {
  mkdirSync(dirname(touchLockPath()), { recursive: true });
  writeFileSync(touchLockPath(), content);
}

async function endedProcess(): Promise<number> {
  const child = Bun.spawn(["true"]);
  await child.exited;
  return child.pid;
}

describe("one touch at a time", () => {
  test.each(TOUCHES)("a second request for %s fails while the first is open, and never starts", async (method) => {
    const started: string[] = [];

    const error = await oneTouchAtATime(method, () =>
      rejectedWith(
        oneTouchAtATime(method, async () => started.push("second"), KEPT),
        BUSY,
      ),
    );

    expect(error.message).toEndWith(`so ${KEPT}`);
    expect(error.hint).toContain(touchLockPath());
    expect(started).toEqual([]);
  });

  test("the turn ends with the request, also when it fails", async () => {
    const failing = oneTouchAtATime("key", async () => {
      expect(existsSync(touchLockPath())).toBe(true);
      throw new Error("not touched");
    });

    await expect(failing).rejects.toThrow("not touched");
    expect(existsSync(touchLockPath())).toBe(false);
    expect(await oneTouchAtATime("touch-id", async () => "again")).toBe("again");
  });

  test("the terminal method takes no lock and waits for nobody", async () => {
    lockFile(`${process.pid}`);

    expect(await oneTouchAtATime("terminal", async () => "asked")).toBe("asked");
    expect(readFileSync(touchLockPath(), "utf8")).toBe(`${process.pid}`);
  });

  test("a lock whose process is gone is taken over", async () => {
    lockFile(`${await endedProcess()}\nan earlier start`);

    expect(await oneTouchAtATime("touch-id", async () => "asked")).toBe("asked");
    expect(existsSync(touchLockPath())).toBe(false);
  });

  test("a home that cannot hold the lock fails closed", async () => {
    mkdirSync(join(repo.parent, "home"), { recursive: true });
    writeFileSync(join(repo.parent, "home", ".ari"), "not a directory\n");
    const started: string[] = [];

    const error = await rejectedWith(
      oneTouchAtATime("touch-id", async () => started.push("asked")),
      "ApprovePresenceUnavailable",
    );

    expect(error.message).toContain(touchLockPath());
    expect(started).toEqual([]);
  });

  test("a second command shows no dialog while the first one waits, and the first is still recorded", async () => {
    const id = await blockedTask(repo);
    const code = await propose(repo, id, "--answer", FIRST_ANSWER);
    const first = await approvalAtPrompt(repo, [...ACCEPT, code, "--json"], HOLD_MARKER, touchId(repo, "hold"));

    const second = await acceptOverPipes(repo, [code]);
    const asked = askedReasons(repo);
    const status = taskRecord(repo, id).status;
    const recorded = await first.type(`${HOLD_ACCEPT}\n`);

    expect(failure(second)).toMatchObject({ _tag: BUSY, exitCode: 1 });
    expect(second.stderr).not.toContain(FIRST_ANSWER);
    expect(asked).toHaveLength(1);
    expect(status).toBe("blocked");
    expect(recorded.exitCode, recorded.stderr).toBe(0);
    expect(taskRecord(repo, id).status).toBe("active");
  });
});
