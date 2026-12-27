import { args, type CommandContext } from "@r5n/cli-core";
import type { AriadneState } from "../define-command";
import { INSTALL_AGENT_NAMES } from "../services/install/planner";

export const installArgs = args({
  agent: { description: `Agents to set up, comma-separated: ${INSTALL_AGENT_NAMES.join(", ")}`, type: "string" },
  check: {
    description: "Write nothing and exit 1 unless the plan is up to date and every check passes (for CI)",
    type: "boolean",
  },
  dryRun: { alias: "d", description: "Show the plan and write nothing", type: "boolean" },
  gitHooks: { description: "Install the pre-commit and pre-push git hooks", type: "boolean" },
  hooks: { description: "Install each agent's hooks", type: "boolean" },
  pack: { description: "Default methodology pack for new tasks, written to .ari/config.json", type: "string" },
  presence: {
    description:
      "Let agents on this machine start the approval dialog, which then only a security key or Touch ID confirms; takes no other option",
    type: "boolean",
  },
  reviewAgent: { description: "Agent for the review gate and 'ari review' (with --task-agent)", type: "string" },
  reviewModel: { description: "Model for the review agent (default: the agent CLI's own)", type: "string" },
  runSetup: {
    description:
      "One command that prepares each run worktree, split into argv without a shell and written to run.setup in .ari/config.json; a person then trusts it",
    type: "string",
  },
  scope: {
    description:
      "Where to set ari up: project, this repository (default), or user, the session start hook and agent guidance in your home directory for every repository",
    type: "string",
  },
  signing: {
    description:
      "Require signed decisions: set decisions.signing to required and list your SSH signing key in .ari/allowed_signers",
    type: "boolean",
  },
  taskAgent: { description: "Agent that 'ari run' gives tasks to (with --review-agent)", type: "string" },
  taskModel: { description: "Model for the task agent (default: the agent CLI's own)", type: "string" },
  yes: {
    alias: "y",
    description: "Accept the recommended defaults: found agents, every supported target, no questions",
    type: "boolean",
  },
});

export type InstallContext = CommandContext<AriadneState, typeof installArgs>;
