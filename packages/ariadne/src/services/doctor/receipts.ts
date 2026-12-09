import { HOOK_ADAPTERS } from "../hooks/adapters";
import { agentHooksFile } from "../hooks/install";
import { type InstallReceipt, inspectReceipts } from "../hooks/install-receipt";
import { settingsText } from "../hooks/settings-file";
import { installCommand } from "../install/commands";
import type { RemovableFile } from "../integrations/managed-file";
import type { InstallScope, ScopeBase } from "../integrations/scope";
import { LEGACY_MCP_TARGETS, legacyMcpFile, MCP_RECEIPTS } from "../legacy/mcp";
import { LEGACY_SKILL_TARGETS, legacySkillFiles, SKILLS_RECEIPTS } from "../legacy/skills";
import { type DoctorCheck, pass, quote, warn } from "./result";

type Kind = "hooks" | "mcp" | "skill";
type Store = { kind: Kind; name: string };
type Verdict = { matches: number; edited: number; problems: string[]; fixes: string[] };
type Described = { agent: string; managed: RemovableFile };

const NAME = "receipts";
const STORES: readonly Store[] = [
  { kind: "hooks", name: "hooks.json" },
  { kind: "mcp", name: MCP_RECEIPTS },
  { kind: "skill", name: SKILLS_RECEIPTS },
];
const REINSTALL_FALLBACK = "ari install";
const LEGACY_FLAGS: Readonly<Record<Exclude<Kind, "hooks">, string>> = { mcp: "--mcp", skill: "--skills" };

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
  const owned = ownedBy(target, text);
  if (owned === null) return;
  if (text === null || !owned) {
    verdict.problems.push(`the receipt for ${file} (${scope.scope}) names ari entries that are no longer there`);
    verdict.fixes.push(repair(kind, target.agent, scope.scope));
    return;
  }
  if (text === receipt.installed) verdict.matches++;
  else verdict.edited++;
}

function describe(scope: ScopeBase, kind: Kind, file: string): Described | null {
  switch (kind) {
    case "hooks": {
      const adapter = HOOK_ADAPTERS.find((candidate) => candidate.file === file);
      return adapter === undefined
        ? null
        : { agent: adapter.name, managed: agentHooksFile(scope.base, adapter, scope.receipts) };
    }
    case "mcp": {
      const target = LEGACY_MCP_TARGETS.find((candidate) => candidate[scope.scope] === file);
      const managed = target === undefined ? null : legacyMcpFile(target, scope);
      return target === undefined || managed === null ? null : { agent: target.agent, managed };
    }
    case "skill": {
      for (const target of LEGACY_SKILL_TARGETS) {
        const managed = legacySkillFiles(target, scope).find((candidate) => candidate.file === file);
        if (managed !== undefined) return { agent: target.agent, managed };
      }
      return null;
    }
  }
}

function readText(scope: ScopeBase, file: string): string | null | undefined {
  try {
    return settingsText(scope.base, file);
  } catch {
    return undefined;
  }
}

function ownedBy({ managed }: Described, text: string | null): boolean | null {
  try {
    return managed.managed(text);
  } catch {
    return null;
  }
}

function repair(kind: Kind, agent: string, scope: InstallScope): string {
  if (kind === "hooks") return installCommand({ agent, kind }) ?? REINSTALL_FALLBACK;
  const where = scope === "user" ? " --scope user" : "";
  return `ari uninstall ${LEGACY_FLAGS[kind]} --agent ${agent}${where} --yes`;
}
