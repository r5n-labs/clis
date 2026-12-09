import type { RetiredCommand } from "@r5n/cli-core";

const LEGACY_UNINSTALL = "ari uninstall --mcp --skills";

export const RETIRED_COMMANDS: readonly RetiredCommand[] = [
  {
    hint: 'The ari CLI now covers every tool of the MCP server. Run "ari uninstall --mcp --skills" to remove what ari 0.7 registered here, and add "--scope user" for your home directory. A server you added to Claude Code yourself goes with "claude mcp remove --scope user ari".',
    path: "mcp",
    replacement: LEGACY_UNINSTALL,
  },
  {
    hint: 'ari\'s hooks and its AGENTS.md block now carry what the skills taught. Run "ari uninstall --mcp --skills" to remove what ari 0.7 installed here, and add "--scope user" for your home directory.',
    path: "skills",
    replacement: LEGACY_UNINSTALL,
  },
  {
    hint: 'Run "ari install" to set ari up, then tune testGlobs, regression.setup and checkTimeoutSeconds as the README\'s "Tuning ari to a repository" section describes. "ari uninstall --skills" removes the ariadne-setup skill that ari 0.7 installed.',
    path: "setup",
    replacement: "ari install",
  },
];
