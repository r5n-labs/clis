import { escapeHidden } from "../../domain/visible-text";
import type { InstallCheck } from "../install/types";

export type DoctorStatus = "ok" | "warn" | "fail";
export type DoctorCheck = { name: string; status: DoctorStatus; detail: string; hint: string | null };
export type DoctorSkip = { name: string; reason: string };
export type DoctorCounts = Record<DoctorStatus, number>;
export type DoctorReport = {
  root: string | null;
  version: string;
  ok: boolean;
  summary: DoctorCounts;
  checks: DoctorCheck[];
  skipped: DoctorSkip[];
};

const LINE_CHARACTERS = /[\t\n]/g;
const LINE_ESCAPES: Readonly<Record<string, string>> = { "\t": "\\u0009", "\n": "\\u000a" };

export function pass(name: string, detail: string): DoctorCheck {
  return { detail, hint: null, name, status: "ok" };
}

export function warn(name: string, detail: string, hint: string): DoctorCheck {
  return { detail, hint, name, status: "warn" };
}

export function fail(name: string, detail: string, hint: string): DoctorCheck {
  return { detail, hint, name, status: "fail" };
}

export function countChecks(checks: readonly DoctorCheck[]): DoctorCounts {
  return {
    fail: checks.filter((check) => check.status === "fail").length,
    ok: checks.filter((check) => check.status === "ok").length,
    warn: checks.filter((check) => check.status === "warn").length,
  };
}

export function visibleLine(text: string): string {
  return escapeHidden(text).replace(LINE_CHARACTERS, (character) => LINE_ESCAPES[character] ?? character);
}

export function quote(text: string): string {
  return `'${text.replaceAll("'", "'\\''")}'`;
}

export function fromInstallCheck(check: InstallCheck, fallbackHint: string): DoctorCheck {
  return check.ok ? pass(check.name, check.detail) : fail(check.name, check.detail, check.hint ?? fallbackHint);
}
