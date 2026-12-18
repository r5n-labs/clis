import { color } from "@r5n/cli-core";
import { type DoctorCheck, type DoctorReport, type DoctorStatus, visibleLine } from "../services/doctor/result";

const NAME_WIDTH = 26;
const STATUS_WIDTH = 6;
const INDENT = " ".repeat(STATUS_WIDTH);

const LABELS: Readonly<Record<DoctorStatus, string>> = { fail: "FAIL", ok: "ok", warn: "warn" };

export function renderChecks(checks: readonly DoctorCheck[]): string[] {
  return checks.flatMap((check) => {
    const head = `${paint(check.status, pad(LABELS[check.status], STATUS_WIDTH))}${pad(check.name, NAME_WIDTH)}${visibleLine(check.detail)}`;
    return check.hint === null || check.status === "ok" ? [head] : [head, `${INDENT}fix: ${visibleLine(check.hint)}`];
  });
}

export function renderDoctor(report: DoctorReport): string {
  const { fail, ok, warn } = report.summary;
  const skipped =
    report.skipped.length === 0 ? [] : ["", ...report.skipped.map((skip) => `skipped ${skip.name}: ${skip.reason}`)];
  const tail = `${ok} ok, ${warn} warning(s), ${fail} failure(s)`;
  return [...renderChecks(report.checks), ...skipped, "", tail].join("\n");
}

function paint(status: DoctorStatus, text: string): string {
  switch (status) {
    case "ok":
      return color.green(text);
    case "warn":
      return color.yellow(text);
    case "fail":
      return color.red(text);
  }
}

export function pad(text: string, width: number): string {
  const visible = Bun.stringWidth(text);
  return visible >= width ? `${text} ` : `${text}${" ".repeat(width - visible)}`;
}
