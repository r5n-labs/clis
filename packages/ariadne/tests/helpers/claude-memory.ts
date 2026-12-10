import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { sha256Hex } from "../../src/domain/hash";
import type { TestRepo } from "./git-repo";

export type MemoryFields = { name?: string; description?: string; type?: string; body: string };

export const NO_AUTO_MEMORY = `${JSON.stringify({ autoMemoryEnabled: false }, null, 2)}\n`;

export function fixtureHome(repo: TestRepo): string {
  return join(repo.parent, "home");
}

export function encodedName(path: string): string {
  return path.replace(/[^A-Za-z0-9]/g, "-");
}

export function projectMemory(repo: TestRepo, config = join(fixtureHome(repo), ".claude")): string {
  return join(config, "projects", encodedName(repo.root), "memory");
}

export function memoryText(fields: MemoryFields): string {
  const keys = (["name", "description", "type"] as const).filter((key) => fields[key] !== undefined);
  if (keys.length === 0) return fields.body;
  const lines = keys.map((key) => `${key}: ${fields[key]}`);
  return ["---", ...lines, "---", fields.body].join("\n");
}

export function writeMemory<const K extends string>(
  directory: string,
  files: Record<K, string | MemoryFields>,
): Record<K, string> {
  mkdirSync(directory, { recursive: true });
  return Object.fromEntries(
    Object.entries<string | MemoryFields>(files).map(([name, content]) => {
      const text = typeof content === "string" ? content : memoryText(content);
      writeFileSync(join(directory, name), text);
      return [name, sha256Hex(text)];
    }),
  ) as Record<K, string>;
}

export function turnAutoMemoryOff(repo: TestRepo): void {
  repo.write(".claude/settings.json", NO_AUTO_MEMORY);
}

export function writeProposal(repo: TestRepo, proposal: unknown, name = "proposal.json"): string {
  const directory = join(repo.parent, "proposals");
  mkdirSync(directory, { recursive: true });
  const path = join(directory, name);
  writeFileSync(path, `${JSON.stringify(proposal, null, 2)}\n`);
  return path;
}
