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
  { path: "new", replacement: "ari task --new <title>" },
  { path: "list", replacement: "ari task" },
  { path: "show", replacement: "ari task <id>" },
  { path: "ready", replacement: "ari task <id> --ready" },
  { path: "start", replacement: "ari task <id> --start" },
  { path: "block", replacement: "ari task <id> --block <question>" },
  {
    hint: 'A person answers a blocked task with "ari approve <id> --answer <text>".',
    path: "resolve",
    replacement: "ari approve <id> --answer <text>",
  },
  {
    hint: 'A person accepts a changed contract with "ari approve <id> --contract --reason <text>".',
    path: "amend",
    replacement: "ari approve <id> --contract --reason <text>",
  },
  {
    hint: 'A person reviews and trusts the configured commands with "ari approve --config"; "--revoke" removes the record.',
    path: "trust",
    replacement: "ari approve --config",
  },
  {
    hint: 'Run "ari install" instead. It creates .ari/ and the AGENTS.md block when they are missing; "--agent <names> --hooks" replaces "--agents <names>".',
    path: "init",
    replacement: "ari install",
  },
  {
    hint: 'Run "ari install --agent <name> --hooks" instead, or "ari install --git-hooks" for git.',
    path: "hooks install",
    replacement: "ari install --agent <name> --hooks",
  },
  {
    hint: 'A person removes hooks with "ari uninstall --agent <name> --hooks", or "--git-hooks" for git.',
    path: "hooks uninstall",
    replacement: "ari uninstall --agent <name> --hooks",
  },
  {
    hint: 'Run "ari install --dry-run --json" in the repository instead; its "agents" and "gitHooks" fields list every hook integration and whether it is installed.',
    path: "hooks list",
    replacement: "ari install --dry-run",
  },
  { path: "hooks", replacement: "ari install" },
  {
    hint: 'Run "ari install --dry-run --json" in a repository instead; its "agents" field lists each agent\'s binary, version and hooks.',
    path: "agents detect",
    replacement: "ari install --dry-run",
  },
  { path: "knowledge list", replacement: "ari memory" },
  { path: "knowledge search", replacement: "ari memory --search <words>" },
  { path: "knowledge show", replacement: "ari memory <id>" },
  { path: "knowledge archive", replacement: "ari memory <id> --archive" },
  { path: "knowledge restore", replacement: "ari memory <id> --unarchive" },
  { path: "knowledge", replacement: "ari memory" },
  { path: "snapshot list", replacement: "ari memory --snapshots" },
  { path: "snapshot show", replacement: "ari memory --snapshots <id>" },
  {
    hint: 'A person restores a snapshot with "ari memory --restore <id>".',
    path: "snapshot restore",
    replacement: "ari memory --restore <id>",
  },
  { path: "snapshot", replacement: "ari memory --snapshot" },
  {
    hint: 'Run "ari memory --sleep" with the same options instead, for example "ari memory --sleep --undo".',
    path: "sleep",
    replacement: "ari memory --sleep",
  },
  { path: "replay", replacement: "ari verify --replay" },
];
