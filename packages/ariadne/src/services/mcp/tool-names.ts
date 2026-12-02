export const MCP_TOOL_NAMES: readonly string[] = [
  "ari_block",
  "ari_check",
  "ari_context",
  "ari_done",
  "ari_knowledge_search",
  "ari_list",
  "ari_new",
  "ari_next",
  "ari_note",
  "ari_ready",
  "ari_show",
  "ari_snapshot",
  "ari_snapshot_list",
  "ari_snapshot_show",
  "ari_start",
];

export type HumanOnlyOperation = { operation: string; command: string; verb: string };

export const HUMAN_ONLY_OPERATIONS: readonly HumanOnlyOperation[] = [
  { command: "ari approve", operation: "approve", verb: "approve" },
  { command: "ari amend", operation: "amend", verb: "amend" },
  { command: "ari resolve", operation: "resolve", verb: "resolve" },
  { command: "ari trust", operation: "trust", verb: "trust" },
  { command: "ari install", operation: "install", verb: "install" },
  { command: "ari uninstall", operation: "uninstall", verb: "uninstall" },
  { command: "ari snapshot restore", operation: "snapshot restore", verb: "restore" },
  { command: "ari sleep", operation: "sleep apply", verb: "apply" },
  { command: "ari knowledge restore", operation: "knowledge restore", verb: "restore" },
];
