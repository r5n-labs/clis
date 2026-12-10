import { defineCommand } from "../define-command";
import { reportCreate } from "./report/create";
import { reportExport } from "./report/export";
import { reportShow } from "./report/inspect";
import { reportList } from "./report/list";
import { reportVerify } from "./report/verify";

export const report = defineCommand({
  name: "report",
  description: "Create review snapshots, read them, export their handoff and import verdicts",
  subcommands: [reportCreate, reportList, reportShow, reportExport, reportVerify],
});
