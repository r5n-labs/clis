import { defineCommand } from "../define-command";
import { reportCreate } from "./report/create";
import { reportBatch, reportExport, reportHtml } from "./report/export";
import { reportEvidence, reportShow } from "./report/inspect";
import { reportList } from "./report/list";

export const report = defineCommand({
  name: "report",
  description: "Create and inspect review snapshots",
  subcommands: [reportCreate, reportList, reportShow, reportEvidence, reportBatch, reportExport, reportHtml],
});
