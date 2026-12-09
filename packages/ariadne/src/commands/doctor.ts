import { FAILURE_EXIT_CODE } from "@r5n/cli-core";
import { defineCommand } from "../define-command";
import { runDoctor } from "../services/doctor/run";
import { renderDoctor } from "./doctor-render";

export const doctor = defineCommand({
  description: "Check the setup without changing anything: ari, configuration, trust, integrations, tasks and memory",
  examples: ["ari doctor", "ari doctor --json"],
  json: true,
  name: "doctor",
  tier: "advanced",
  run: async (ctx) => {
    const report = await runDoctor({ cwd: process.cwd(), version: ctx.cli.version ?? "" });
    ctx.output.result(report, renderDoctor);
    return report.ok ? undefined : FAILURE_EXIT_CODE;
  },
});
