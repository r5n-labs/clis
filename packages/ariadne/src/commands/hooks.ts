import { positionals } from "@r5n/cli-core";
import { defineCommand } from "../define-command";
import { respondToHook } from "../services/hooks/registry";
import { stopGitProcesses } from "../services/repo";

export const hook = defineCommand({
  description: "Answer an agent hook: reads the agent's JSON payload on stdin and prints its decision",
  examples: ["ari hook claude before-edit < payload.json"],
  name: "hook",
  positionals: positionals({
    agent: { description: "Agent name", required: true },
    event: { description: "before-edit, before-shell, after-tool, stop, pre-compact or session-start", required: true },
  }),
  run: async (ctx) => {
    const stdin = process.stdin.isTTY ? "" : await Bun.stdin.text();
    const response = await respondToHook(ctx.positionals.agent, ctx.positionals.event, stdin, process.cwd());
    if (response.expired) stopGitProcesses();
    if (response.warning !== null) process.stderr.write(`${response.warning}\n`);
    if (response.stdout.length > 0) process.stdout.write(`${response.stdout}\n`);
  },
  tier: "internal",
});
