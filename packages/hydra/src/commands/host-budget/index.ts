import { defineCommand } from "../../define-command";
import { hostBudgetCheck } from "./check";
import { hostBudgetPrint } from "./print";

export const hostBudget = defineCommand({
  name: "host-budget",
  description: "Print or check the host budget the host daemon admits guests against",
  subcommands: [hostBudgetPrint, hostBudgetCheck],
});
