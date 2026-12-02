import { HOOK_ADAPTERS } from "../hooks/adapters";
import { agentHooksInstalled } from "../hooks/install";
import { type InstallReceipt, inspectReceipts } from "../hooks/install-receipt";
import { settingsText } from "../hooks/settings-file";
import { installCommand } from "../install/commands";
import type { ManagedFile } from "../integrations/managed-file";
import type { InstallScope, ScopeBase } from "../integrations/scope";
import { MCP_TARGETS, mcpManagedFile } from "../mcp/install";
import { SKILL_TARGETS, skillManagedFile } from "../skills/install";
import { type DoctorCheck, pass, quote, warn } from "./result";

type Kind = "hooks" | "mcp" | "skill";
type Store = { kind: Kind; name: string };
type Verdict = { matches: number; edited: number; problems: string[]; fixes: string[] };

const NAME = "receipts";
const STORES: readonly Store[] = [
  { kind: "hooks", name: "hooks.json" },
  { kind: "mcp", name: "mcp.json" },
  { kind: "skill", name: "skills.json" },
];
const REINSTALL_FALLBACK = "ari install";

export function checkReceipts(scopes: readonly ScopeBase[]): DoctorCheck {
  const verdict: Verdict = { edited: 0, fixes: [], matches: 0, problems: [] };
  for (const scope of scopes) {
    for (const store of STORES) {
      if (store.kind === "hooks" && scope.scope === "user") continue;
      inspectStore(scope, store, verdict);
    }
  }
  if (verdict.problems.length > 0) {
    return warn(
      NAME,
      `${verdict.problems.join("; ")}; uninstall would remove only ari's entries instead of restoring files byte for byte`,
      [...new Set(verdict.fixes)].join("; "),
    );
  }
  const total = verdict.matches + verdict.edited;
  if (total === 0) return pass(NAME, "no receipts: nothing was installed through ari here");
  const edited = verdict.edited === 0 ? "" : `; ${verdict.edited} edited since install, which uninstall keeps`;
  return pass(NAME, `${verdict.matches} of ${total} match their files${edited}`);
}

function inspectStore(scope: ScopeBase, store: Store, verdict: Verdict): void {
  const found = inspectReceipts(scope.receipts, store.name);
  if (found.state === "absent") return;
  if (found.state === "unreadable") {
    verdict.problems.push(`${found.path} cannot be read`);
    verdict.fixes.push(`rm ${quote(found.path)}`);
    return;
  }
  for (const [file, receipt] of Object.entries(found.receipts)) judge(scope, store.kind, file, receipt, verdict);
}

function judge(scope: ScopeBase, kind: Kind, file: string, receipt: InstallReceipt, verdict: Verdict): void {
  const target = describe(scope, kind, file);
  if (target === null) return;
  const text = readText(scope, file);
  if (text === undefined) return;
  const owned = ownedBy(target, scope, text);
  if (owned === null) return;
  if (text === null || !owned) {
    verdict.problems.push(`the receipt for ${file} (${scope.scope}) names ari entries that are no longer there`);
    verdict.fixes.push(reinstall(kind, target.agent, scope.scope));
    return;
  }
  if (text === receipt.installed) verdict.matches++;
  else verdict.edited++;
}

type Described = { agent: string; hooks?: (typeof HOOK_ADAPTERS)[number]; managed?: ManagedFile };

function describe(scope: ScopeBase, kind: Kind, file: string): Described | null {
  if (kind === "hooks") {
    const adapter = HOOK_ADAPTERS.find((candidate) => candidate.file === file);
    return adapter === undefined ? null : { agent: adapter.name, hooks: adapter };
  }
  if (kind === "mcp") {
    const target = MCP_TARGETS.find((candidate) => candidate[scope.scope] === file);
    return target === undefined ? null : { agent: target.agent, managed: mcpManagedFile(target, scope) };
  }
  const target = SKILL_TARGETS.find((candidate) => candidate[scope.scope] === file);
  return target === undefined ? null : { agent: target.agent, managed: skillManagedFile(target, scope) };
}

function readText(scope: ScopeBase, file: string): string | null | undefined {
  try {
    return settingsText(scope.base, file);
  } catch {
    return undefined;
  }
}

function ownedBy(target: Described, scope: ScopeBase, text: string | null): boolean | null {
  try {
    if (target.hooks !== undefined) return agentHooksInstalled(scope.base, target.hooks);
    return target.managed === undefined ? null : target.managed.managed(text);
  } catch {
    return null;
  }
}

function reinstall(kind: Kind, agent: string, scope: InstallScope): string {
  return installCommand({ agent, kind, scope }) ?? REINSTALL_FALLBACK;
}
