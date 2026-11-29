import { closeSync, fsyncSync, openSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  type AnchorState,
  anchorDifferences,
  anchorInputs,
  type HostInterfaces,
  PF_ANCHOR,
  PF_ANCHOR_POINT,
  PF_TABLES,
  type RenderedAnchor,
  renderAnchor,
} from "./macos-pf";
import type { Pfctl } from "./pfctl";

export type NetFindingCode =
  | "anchor-point"
  | "anchor-readback"
  | "guest-range-clash"
  | "pf-disabled"
  | "pf-failed"
  | "reference-release"
  | "unsupported";

export type NetFinding = { code: NetFindingCode; detail: string; fix: string; level: "error" | "warning" };

export type NetState = "failing" | "off" | "ok";

export type NetDrift = { at: string; differences: string[] };

export type NetStatus = {
  anchor: string;
  bridges: string[];
  checkedAt: string | null;
  enforced: boolean;
  findings: NetFinding[];
  lastDrift: NetDrift | null;
  loadedAt: string | null;
  reference: boolean;
  state: NetState;
};

export type HostFirewall = { check(maxAgeMs?: number): Promise<NetStatus>; status(): NetStatus };

export type PfFirewallOptions = {
  guestRanges: readonly string[];
  interfaces?: () => HostInterfaces;
  log: (line: string) => void;
  now?: () => number;
  pfctl: Pfctl;
  stateDir: string;
};

type Applied = { readback: AnchorState; rendered: RenderedAnchor };

const REFERENCE_FILE = "pf-reference.json";
const ANCHOR_FILE = "pf-anchor.conf";
const PRIVATE_FILE = 0o600;
const TOKEN_VALUE = /^\d+$/;

export function offNetStatus(detail: string): NetStatus {
  return {
    ...uncheckedStatus("off"),
    findings: [
      { code: "unsupported", detail, fix: "Run the host daemon on macOS to load the pf anchor", level: "warning" },
    ],
  };
}

function uncheckedStatus(state: NetState): NetStatus {
  return {
    anchor: PF_ANCHOR,
    bridges: [],
    checkedAt: null,
    enforced: false,
    findings: [],
    lastDrift: null,
    loadedAt: null,
    reference: false,
    state,
  };
}

export function pfFirewall(options: PfFirewallOptions): HostFirewall {
  const { log, pfctl, stateDir } = options;
  const now = options.now ?? Date.now;
  const interfaces = options.interfaces;
  const referenceFile = join(stateDir, REFERENCE_FILE);
  const anchorFile = join(stateDir, ANCHOR_FILE);
  let token: string | undefined;
  let applied: Applied | undefined;
  let lastDrift: NetDrift | null = null;
  let loadedAt: string | null = null;
  let checkedAtMs = Number.NEGATIVE_INFINITY;
  let current = uncheckedStatus("failing");
  let running: Promise<NetStatus> | undefined;

  const stamp = () => new Date(now()).toISOString();

  const takeReference = async (findings: NetFinding[], replacing: boolean): Promise<void> => {
    const previous = replacing ? readReference(referenceFile) : undefined;
    const fresh = await pfctl.enable();
    token = fresh;
    writePrivate(referenceFile, `${JSON.stringify({ takenAt: stamp(), token: fresh })}\n`);
    log(`took a pf enable reference${previous ? ", replacing the one recorded before" : ""}`);
    if (!previous || previous === fresh) return;
    await pfctl.release(previous).catch((error: unknown) => {
      const detail = `The pf enable reference recorded before this one could not be released: ${message(error)}`;
      log(detail);
      findings.push({
        code: "reference-release",
        detail,
        fix: "pfctl -s References lists the references pf holds; a stale one only keeps pf enabled",
        level: "warning",
      });
    });
  };

  const readAnchor = async (): Promise<AnchorState> => {
    const rules = await pfctl.anchorRules(PF_ANCHOR);
    const tables = {} as AnchorState["tables"];
    for (const name of PF_TABLES) tables[name] = await pfctl.table(PF_ANCHOR, name);
    return { rules, tables };
  };

  const load = async (rendered: RenderedAnchor, reason: string): Promise<void> => {
    applied = undefined;
    writePrivate(anchorFile, rendered.text);
    await pfctl.load(PF_ANCHOR, anchorFile);
    applied = { readback: await readAnchor(), rendered };
    loadedAt = stamp();
    log(`loaded the pf anchor ${PF_ANCHOR}: ${reason}`);
  };

  const apply = async (rendered: RenderedAnchor, findings: NetFinding[]): Promise<boolean> => {
    if (!applied) {
      await load(
        rendered,
        loadedAt === null ? "first load since the daemon started" : "the last load was not confirmed",
      );
    } else {
      const drift = anchorDifferences(applied.readback, await readAnchor());
      if (drift.length > 0) {
        lastDrift = { at: stamp(), differences: drift };
        log(`the loaded pf anchor ${PF_ANCHOR} changed outside the daemon: ${drift.join("; ")}`);
        await load(rendered, "restored after a change outside the daemon");
      } else if (rendered.text !== applied.rendered.text) {
        await load(rendered, refreshReason(applied.rendered, rendered));
      }
    }
    const readback = anchorDifferences(rendered, (applied as Applied).readback);
    if (readback.length === 0) return true;
    findings.push({
      code: "anchor-readback",
      detail: `pfctl reads the anchor back differently from the rendered text: ${readback.join("; ")}`,
      fix: "Compare hydra net print with pfctl -a com.apple/hydra -sr; no linux guest is admitted until they match",
      level: "error",
    });
    return false;
  };

  const run = async (): Promise<NetStatus> => {
    const findings: NetFinding[] = [];
    const rendered = renderAnchor(anchorInputs(options.guestRanges, interfaces?.()));
    let enforced = false;
    try {
      if (token === undefined) await takeReference(findings, true);
      if (!(await pfctl.enabled())) {
        findings.push({
          code: "pf-disabled",
          detail: "pf was disabled; the daemon took a new enable reference",
          fix: "Find what ran pfctl -d; pfctl -E references keep pf enabled for every user of it",
          level: "warning",
        });
        log("pf was disabled; taking a new enable reference");
        await takeReference(findings, false);
        if (!(await pfctl.enabled())) throw new Error("pf stays disabled after pfctl -E");
      }
      const anchorPoint = (await pfctl.mainRules()).some((line) => line.startsWith(PF_ANCHOR_POINT));
      if (!anchorPoint) {
        findings.push({
          code: "anchor-point",
          detail: `The main pf ruleset has no ${PF_ANCHOR_POINT} anchor point, so pf never evaluates ${PF_ANCHOR}`,
          fix: "Reload the stock ruleset with pfctl -f /etc/pf.conf, and find what replaced it; Hydra never edits pf.conf",
          level: "error",
        });
      }
      const clashes = rendered.inputs.clashes;
      if (clashes.length > 0) {
        findings.push({
          code: "guest-range-clash",
          detail: `The guest ranges hold this host's own ${clashes.join(", ")}, so the anchor would cut the host off from that network; the daemon does not load it`,
          fix: "Give each fleet a guestRange that no host interface uses, then restart the host daemon",
          level: "error",
        });
      } else {
        enforced = (await apply(rendered, findings)) && anchorPoint;
      }
    } catch (error) {
      findings.push({
        code: "pf-failed",
        detail: message(error),
        fix: "Run the host daemon as root, check that pfctl answers, and run hydra net verify",
        level: "error",
      });
    }
    checkedAtMs = now();
    current = {
      anchor: PF_ANCHOR,
      bridges: [...rendered.inputs.bridges],
      checkedAt: stamp(),
      enforced,
      findings,
      lastDrift,
      loadedAt,
      reference: token !== undefined,
      state: findings.some((finding) => finding.level === "error") ? "failing" : "ok",
    };
    return current;
  };

  return {
    check: (maxAgeMs = 0) => {
      if (running) return running;
      if (now() - checkedAtMs < maxAgeMs) return Promise.resolve(current);
      running = run().finally(() => {
        running = undefined;
      });
      return running;
    },
    status: () => current,
  };
}

function refreshReason(before: RenderedAnchor, after: RenderedAnchor): string {
  const changed = [
    before.inputs.bridges.join() === after.inputs.bridges.join() ? "" : "the guest bridges changed",
    before.inputs.self.join() === after.inputs.self.join() ? "" : "the host's addresses changed",
    before.inputs.guestRanges.join() === after.inputs.guestRanges.join() ? "" : "the guest ranges changed",
  ].filter((reason) => reason.length > 0);
  return changed.length === 0 ? "re-rendered" : changed.join(" and ");
}

function readReference(path: string): string | undefined {
  try {
    const recorded = JSON.parse(readFileSync(path, "utf-8")) as { token?: unknown };
    return typeof recorded.token === "string" && TOKEN_VALUE.test(recorded.token) ? recorded.token : undefined;
  } catch {
    return undefined;
  }
}

function writePrivate(path: string, text: string): void {
  const staged = `${path}.${process.pid}.tmp`;
  rmSync(staged, { force: true });
  try {
    const descriptor = openSync(staged, "wx", PRIVATE_FILE);
    try {
      writeFileSync(descriptor, text);
      fsyncSync(descriptor);
    } finally {
      closeSync(descriptor);
    }
    renameSync(staged, path);
  } finally {
    rmSync(staged, { force: true });
  }
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
