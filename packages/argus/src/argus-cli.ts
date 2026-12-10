import { type Cli, defineCli, type RetiredCommand } from "@r5n/cli-core";
import { version } from "../package.json";
import { config, init, report, run } from "./commands";
import { argusSuggestions } from "./help/suggestions";

const FOCUSED_PRESETS =
  "argus config preset comment-contradictions contract-explanations test-meaningfulness test-promises";

const RETIRED: readonly RetiredCommand[] = [
  { path: "check", replacement: "argus run --dry-run" },
  { path: "verify", replacement: "argus report verify <verdicts.json>" },
  { path: "report evidence", replacement: "argus report show <evidence-id>" },
  { path: "report batch", replacement: "argus report export <number>" },
  { path: "report html", replacement: "argus report export --html [path]" },
  { path: "config show", replacement: "argus config --json" },
  { path: "config preset add", replacement: "argus config preset <names...>" },
  {
    path: "config preset upgrade",
    replacement: FOCUSED_PRESETS,
    hint: `Remove methods/comment-accuracy and tests/test-quality with "argus config question <group> <id> --remove", then run "${FOCUSED_PRESETS}".`,
  },
  { path: "config question add", replacement: "argus config question <group> --file <question.json>" },
  { path: "config question edit", replacement: "argus config question <group> <id> --file <patch.json>" },
  { path: "config question remove", replacement: "argus config question <group> <id> --remove" },
];

export function createArgusCli(): Cli {
  return defineCli({
    name: "Argus",
    bin: "argus",
    version,
    description: "Incremental, syntax-aware code reviews with decision models",
    commands: [run, report, init, config],
    suggest: ({ cwd }) => argusSuggestions(cwd),
    retired: RETIRED,
    interactive: { clearOnStart: false },
  });
}
