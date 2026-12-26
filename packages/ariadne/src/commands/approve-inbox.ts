import type { Output } from "@r5n/cli-core";
import { escapeHidden } from "../domain/visible-text";
import { collectInbox } from "../services/approvals/inbox";
import { renderInbox } from "./approve-render";

export async function listInbox(output: Output, root: string): Promise<void> {
  const { items, warnings } = await collectInbox(root);
  for (const warning of warnings) process.stderr.write(`${escapeHidden(warning)}\n`);
  output.result({ items }, renderInbox);
}
