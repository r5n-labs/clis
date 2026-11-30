import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { randomUUID } from "node:crypto";
import {
  appendFileSync,
  chmodSync,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { guardedDestroy } from "../src/drivers/argv";
import type { SlotHandle, SlotSpec } from "../src/drivers/types";
import { LedgerEntryError, LedgerFileError, ledgerPath, openLedger, type SlotLedger } from "../src/supervisor/ledger";
import { type SlotEvent, SlotTransitionError } from "../src/supervisor/slot-machine";
import { fakeDriver } from "./helpers/fake-driver";

const PERMISSION_BITS = 0o777;
const PRIVATE_DIR = 0o700;
const PRIVATE_FILE = 0o600;
const GROUP_WRITABLE_FILE = 0o620;
const GROUP_WRITABLE_DIR = 0o720;
const START = Date.parse("2026-01-05T10:00:00.000Z");
const SECOND_MS = 1000;
const SLOT: SlotHandle = { driver: "apple-container", name: "hydra-acme-linux-1a2b3c", pool: "linux" };
const OTHER: SlotHandle = { driver: "tart", name: "hydra-acme-macos-4d5e6f", pool: "macos" };
const SPEC: SlotSpec = {
  cpus: 2,
  diskGiB: 20,
  docker: false,
  foreignArch: false,
  guestOs: "linux",
  image: "runner",
  memoryMiB: 2048,
  name: SLOT.name,
  pool: SLOT.pool,
  secretBearing: false,
};
const TOKEN = `gh${"s"}_${"a1B2".repeat(9)}`;
const TO_BUSY: readonly SlotEvent[] = [
  { kind: "lease-granted", lease: "lease-1" },
  { kind: "prepare" },
  { kind: "ready" },
  { kind: "minted", runnerId: 42, runnerName: SLOT.name },
  { kind: "online" },
  { kind: "job-started" },
];
const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { force: true, recursive: true });
});

function home(): string {
  const root = mkdtempSync(join(tmpdir(), "hydra-ledger-test-"));
  roots.push(root);
  return join(root, "home");
}

function open(path: string): SlotLedger {
  let tick = 0;
  return openLedger(path, { now: () => new Date(START + tick++ * SECOND_MS) });
}

function busySlot(path: string): SlotLedger {
  const ledger = open(path);
  ledger.request(SLOT);
  for (const event of TO_BUSY) ledger.record(SLOT.name, event);
  return ledger;
}

function thrown(action: () => unknown): Error {
  try {
    action();
  } catch (error) {
    return error as Error;
  }
  throw new Error("expected the action to throw");
}

function line(slot: string, event: Record<string, unknown>): string {
  return `${JSON.stringify({ at: "2026-01-05T10:00:00.000Z", event, slot, v: 1 })}\n`;
}

describe("slot ledger", () => {
  test("replays every slot after a restart from a private file", () => {
    const path = home();
    const ledger = busySlot(path);
    ledger.request(OTHER);
    ledger.record(OTHER.name, { kind: "lease-refused" });

    const replayed = open(path);

    expect(replayed.slots()).toEqual(ledger.slots());
    expect(replayed.get(SLOT.name)).toMatchObject({ lease: "lease-1", phase: "busy", runner: { id: 42 } });
    expect(replayed.get(OTHER.name)?.phase).toBe("waiting");
    expect(replayed.droppedBytes).toBe(0);
    expect(statSync(join(path, "ledger")).mode & PERMISSION_BITS).toBe(PRIVATE_DIR);
    expect(statSync(ledgerPath(path)).mode & PERMISSION_BITS).toBe(PRIVATE_FILE);
    expect(readFileSync(ledgerPath(path), "utf-8").trimEnd().split("\n")).toHaveLength(TO_BUSY.length + 3);
  });

  test("drops a last line that a crash left unfinished and appends after it", () => {
    const path = home();
    const before = busySlot(path).slots();
    appendFileSync(ledgerPath(path), '{"at":"2026-01-05T10:00:09.000Z","event":{"kind":"exi');

    const recovered = open(path);
    recovered.record(SLOT.name, { code: 0, kind: "exited" });

    expect(recovered.droppedBytes).toBeGreaterThan(0);
    expect(open(path).get(SLOT.name)).toMatchObject({ exitCode: 0, phase: "finishing" });
    expect(open(path).slots().length).toBe(before.length);
  });

  const damage: [string, string, string][] = [
    ["a line that is not JSON", "{not json\n", "line 8 is not JSON"],
    ["an unknown event", line(SLOT.name, { kind: "suspended" }), "line 8 has an invalid event.kind"],
    ["an unknown field", line(SLOT.name, { kind: "online", note: "x" }), "line 8 has an invalid event.note"],
    [
      "a change the slot cannot take",
      line(SLOT.name, { kind: "collected" }),
      'line 8 asks for a change the slot cannot take: Slot hydra-acme-linux-1a2b3c cannot take "collected" while busy',
    ],
    ["a slot never requested", line(OTHER.name, { kind: "prepare" }), "line 8 changes a slot that no earlier line"],
    [
      "a second request for a slot",
      line(SLOT.name, { driver: "apple-container", kind: "requested", pool: "linux" }),
      "line 8 requests a slot that an earlier line already requested",
    ],
  ];

  test.each(damage)("refuses to open a ledger with %s", (_, text, message) => {
    const path = home();
    busySlot(path);
    appendFileSync(ledgerPath(path), text);
    appendFileSync(ledgerPath(path), line(SLOT.name, { code: 0, kind: "exited" }));

    expect(() => open(path)).toThrow(message);
    expect(() => open(path)).toThrow(LedgerFileError);
  });

  test("writes nothing for a change it refuses", () => {
    const path = home();
    const ledger = busySlot(path);
    const file = readFileSync(ledgerPath(path), "utf-8");
    const refusals: [() => unknown, typeof LedgerEntryError | typeof SlotTransitionError][] = [
      [() => ledger.record(SLOT.name, { kind: "drain" }), SlotTransitionError],
      [() => ledger.record(OTHER.name, { kind: "prepare" }), LedgerEntryError],
      [() => ledger.request(SLOT), LedgerEntryError],
      [() => ledger.request({ ...OTHER, name: "Hydra_Acme" }), LedgerEntryError],
      [() => ledger.record(SLOT.name, { code: 1.5, kind: "exited" }), LedgerEntryError],
      [() => ledger.record(SLOT.name, { detail: "line\nbreak", kind: "failed" }), LedgerEntryError],
      [() => ledger.record(SLOT.name, { kind: "online", note: "x" } as SlotEvent), LedgerEntryError],
    ];

    for (const [change, error] of refusals) expect(change).toThrow(error);

    expect(readFileSync(ledgerPath(path), "utf-8")).toBe(file);
    expect(open(path).slots()).toEqual(ledger.slots());
  });

  test("refuses to append once another process has changed the file", () => {
    const path = home();
    const first = open(path);
    const second = open(path);
    first.request(SLOT);

    expect(() => second.request(OTHER)).toThrow("changed after it was read; open the ledger again");
    expect(
      open(path)
        .slots()
        .map((slot) => slot.name),
    ).toEqual([SLOT.name]);
  });

  test("refuses to append once another process has replaced the file, even with the same content", () => {
    const path = home();
    const ledger = open(path);
    ledger.request(SLOT);
    const copy = join(path, "copy.jsonl");
    copyFileSync(ledgerPath(path), copy);
    renameSync(copy, ledgerPath(path));

    expect(() => ledger.request(OTHER)).toThrow("changed after it was read; open the ledger again");
    expect(open(path).get(OTHER.name)).toBeUndefined();
  });

  test("keeps in memory exactly what it wrote", () => {
    const path = home();
    const ledger = busySlot(path);
    const event = { detail: TOKEN, kind: "failed", toJSON: () => ({ detail: "guest stopped", kind: "failed" }) };

    const recorded = ledger.record(SLOT.name, event as unknown as SlotEvent);

    expect(recorded.fault?.detail).toBe("guest stopped");
    expect(ledger.slots()).toEqual(open(path).slots());
  });
});

describe("secret-shaped values", () => {
  const secrets: [string, string][] = [
    ["an installation token", TOKEN],
    ["a fine-grained token", `github_${"pat"}_${"11AAAAAAA0".repeat(3)}`],
    ["a JSON web token", `${"eyJ"}hbGciOiJSUzI1NiJ9.eyJzdWIiOiJ0ZXN0In0.c2lnbmF0dXJl`],
    ["a just-in-time runner configuration", Buffer.from('{".runner":"x",".credentials":"y"}').toString("base64")],
    ["a private key", `-----BEGIN ${"OPENSSH PRIVATE"} KEY-----`],
    ["an authorization header", `Bearer ${"abcd1234".repeat(3)}`],
    ["a URL with credentials", "https://user:password@example.com/hook"],
    ["a webhook URL", "https://discord.com/api/webhooks/123/abc"],
    ["a registration token", "AB12CD34EF56GH78IJ90KL12MN"],
  ];

  test.each(secrets)("refuses %s in a failure detail without repeating it", (_, secret) => {
    const path = home();
    const ledger = busySlot(path);
    const file = readFileSync(ledgerPath(path), "utf-8");

    const refusal = thrown(() => ledger.record(SLOT.name, { detail: `guest said ${secret}`, kind: "failed" }));

    expect(refusal).toBeInstanceOf(LedgerEntryError);
    expect(refusal).toMatchObject({ field: "event.detail", reason: "secret-shaped", slot: SLOT.name });
    expect(refusal.message).not.toContain(secret);
    expect(readFileSync(ledgerPath(path), "utf-8")).toBe(file);
  });

  test("refuses a secret-shaped slot name without naming the slot", () => {
    const ledger = open(home());

    const refusal = thrown(() => ledger.request({ ...SLOT, name: TOKEN }));

    expect(refusal.message).toBe(
      'Refused to record "requested" for a slot: slot looks like a secret, which the ledger never stores',
    );
    expect(refusal).toMatchObject({ field: "slot", slot: undefined });
  });

  test("never names a slot or a field whose own name is secret-shaped", () => {
    const ledger = open(home());
    const refusals = [
      thrown(() => ledger.request({ ...SLOT, name: TOKEN, pool: TOKEN })),
      thrown(() => ledger.record(TOKEN, { detail: `guest said ${TOKEN}`, kind: "failed" })),
      thrown(() => ledger.record(SLOT.name, { kind: "online", [TOKEN]: true } as unknown as SlotEvent)),
    ];

    for (const refusal of refusals) {
      expect(refusal).toBeInstanceOf(LedgerEntryError);
      expect(refusal).toMatchObject({ reason: "secret-shaped" });
      expect(refusal.message).not.toContain(TOKEN);
    }
    expect(refusals.map((refusal) => (refusal as LedgerEntryError).slot)).toEqual([undefined, undefined, SLOT.name]);
    expect((refusals[2] as LedgerEntryError).field).toBe("event");
  });

  test("refuses to open a ledger with an unknown field name, without repeating it", () => {
    const path = home();
    busySlot(path);
    const control = "\u001b]0;owned\u0007";
    appendFileSync(ledgerPath(path), line(SLOT.name, { kind: "online", [control]: 1 }));

    const refusal = thrown(() => open(path));

    expect(refusal.message).toEndWith("line 8 has an invalid event");
    expect(refusal.message).not.toContain("owned");
  });

  test("refuses to open a ledger that holds a secret-shaped value, without repeating it", () => {
    const path = home();
    busySlot(path);
    appendFileSync(ledgerPath(path), line(SLOT.name, { detail: TOKEN, kind: "failed" }));

    const refusal = thrown(() => open(path));

    expect(refusal).toBeInstanceOf(LedgerFileError);
    expect(refusal.message).toContain("line 8 holds a secret-shaped event.detail");
    expect(refusal.message).not.toContain(TOKEN);
  });

  test("keeps ordinary details and generated lease ids", () => {
    const path = home();
    const ledger = open(path);
    ledger.request(SLOT);
    ledger.record(SLOT.name, { kind: "lease-granted", lease: randomUUID() });
    ledger.record(SLOT.name, { kind: "prepare" });

    ledger.record(SLOT.name, { detail: "ACTIONS_RUNNER_INPUT_JITCONFIG was still set after 60 s", kind: "failed" });

    expect(open(path).get(SLOT.name)?.fault?.detail).toBe("ACTIONS_RUNNER_INPUT_JITCONFIG was still set after 60 s");
  });
});

describe("ledger file safety", () => {
  test("refuses a ledger file other users can write", () => {
    const path = home();
    open(path);
    chmodSync(ledgerPath(path), GROUP_WRITABLE_FILE);

    expect(() => open(path)).toThrow("can be written by other users");
  });

  test("refuses a ledger directory other users can write", () => {
    const path = home();
    open(path);
    chmodSync(join(path, "ledger"), GROUP_WRITABLE_DIR);

    expect(() => open(path)).toThrow("can be written by other users");
  });

  test("refuses a ledger directory or file owned by another user", () => {
    const path = home();
    open(path);
    const uid = process.getuid?.() ?? 0;
    const getuid = spyOn(process, "getuid").mockReturnValue(uid + 1);

    try {
      expect(() => open(path)).toThrow(`is owned by uid ${uid}, not by the user running Hydra (uid ${uid + 1})`);
    } finally {
      getuid.mockRestore();
    }
  });

  test("refuses a ledger file that is a symbolic link", () => {
    const path = home();
    open(path);
    const elsewhere = join(path, "elsewhere.jsonl");
    renameSync(ledgerPath(path), elsewhere);
    symlinkSync(elsewhere, ledgerPath(path));

    expect(() => open(path)).toThrow("is a symbolic link");
  });

  test("refuses a ledger directory that is a symbolic link", () => {
    const path = home();
    const elsewhere = join(path, "elsewhere");
    mkdirSync(elsewhere, { mode: PRIVATE_DIR, recursive: true });
    writeFileSync(join(elsewhere, "slots.jsonl"), "", { mode: PRIVATE_FILE });
    symlinkSync(elsewhere, join(path, "ledger"));

    expect(() => open(path)).toThrow("is a symbolic link");
  });
});

describe("destroy guard", () => {
  test("allows a destroy only for a slot the ledger records as being destroyed", async () => {
    const path = home();
    const ledger = busySlot(path);
    const driver = fakeDriver();
    const slot = await driver.create(SPEC);
    const guard = { fleetPrefix: "hydra-acme", protectedNames: [], recorded: ledger.destroyable };

    await expect(guardedDestroy(driver, slot, guard)).rejects.toMatchObject({ reason: "unrecorded" });

    ledger.record(SLOT.name, { code: 0, kind: "exited" });
    ledger.record(SLOT.name, { kind: "collected" });
    expect(ledger.destroyable({ ...slot, pool: "other" })).toBe(false);
    expect(ledger.destroyable({ ...slot, driver: "tart" })).toBe(false);
    await guardedDestroy(driver, slot, guard);
    ledger.record(SLOT.name, { kind: "verified" });

    expect(driver.calls).toEqual([`create ${SLOT.name}`, `destroy ${SLOT.name}`]);
    expect(ledger.destroyable(slot)).toBe(false);
    expect(open(path).get(SLOT.name)?.phase).toBe("verified");
  });
});
