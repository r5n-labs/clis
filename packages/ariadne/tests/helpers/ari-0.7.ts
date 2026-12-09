import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import {
  MCP_PROJECT_INSTALLED,
  MCP_PROJECT_RECEIPTS,
  MCP_USER_INSTALLED,
  MCP_USER_RECEIPTS,
} from "../fixtures/ari-0.7/mcp";
import { SKILL_TEXTS } from "../fixtures/ari-0.7/skills";
import type { TestRepo } from "./git-repo";

export type LegacyScope = "project" | "user";
export type LegacyPlace = { base: string; receipts: string };

const RECEIPT_MODE = 0o600;
const SKILLS_RECEIPTS = "skills.json";
const MCP_RECEIPTS = "mcp.json";
const SHARED_SKILLS = [
  "ariadne",
  "ariadne-design",
  "ariadne-contract",
  "ariadne-implement",
  "ariadne-review",
  "ariadne-memory",
];
const SETUP_SKILL = "ariadne-setup";
const SKILL_DIRECTORIES: Readonly<Record<string, string>> = {
  claude: ".claude/skills",
  codex: ".agents/skills",
  cursor: ".cursor/skills",
  gemini: ".gemini/skills",
};

export function legacyHome(repo: TestRepo): string {
  return join(repo.parent, "home");
}

export function legacyPlace(repo: TestRepo, scope: LegacyScope): LegacyPlace {
  const home = legacyHome(repo);
  return scope === "project"
    ? { base: repo.root, receipts: join(repo.root, ".git", "ari") }
    : { base: home, receipts: join(home, ".ari", "receipts") };
}

export function legacySkillFiles(): Record<string, string> {
  return Object.fromEntries(
    Object.entries(SKILL_DIRECTORIES).flatMap(([agent, directory]) =>
      skillNames(agent).map((name) => [`${directory}/${name}/SKILL.md`, skillText(name)]),
    ),
  );
}

export function legacyMcpFiles(scope: LegacyScope): Readonly<Record<string, string>> {
  return scope === "project" ? MCP_PROJECT_INSTALLED : MCP_USER_INSTALLED;
}

export function writeLegacy(repo: TestRepo, scope: LegacyScope, parts: { mcp?: boolean; skills?: boolean } = {}): void {
  const place = legacyPlace(repo, scope);
  const mcp = parts.mcp ?? true;
  const skills = parts.skills ?? true;
  if (mcp) {
    writeFiles(place.base, legacyMcpFiles(scope));
    writeReceipt(place.receipts, MCP_RECEIPTS, scope === "project" ? MCP_PROJECT_RECEIPTS : MCP_USER_RECEIPTS);
  }
  if (skills) {
    const files = legacySkillFiles();
    writeFiles(place.base, files);
    const receipts = Object.fromEntries(
      Object.entries(files).map(([file, text]) => [file, { installed: text, original: null }]),
    );
    writeReceipt(place.receipts, SKILLS_RECEIPTS, `${JSON.stringify(receipts)}\n`);
  }
}

export function writeFiles(base: string, files: Readonly<Record<string, string>>): void {
  for (const [file, text] of Object.entries(files)) {
    const path = join(base, file);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
  }
}

function writeReceipt(directory: string, name: string, text: string): void {
  mkdirSync(directory, { recursive: true });
  const path = join(directory, name);
  writeFileSync(path, text);
  chmodSync(path, RECEIPT_MODE);
}

function skillNames(agent: string): string[] {
  return agent === "claude" ? [...SHARED_SKILLS, SETUP_SKILL] : SHARED_SKILLS;
}

function skillText(name: string): string {
  const text = SKILL_TEXTS[name];
  if (text === undefined) throw new Error(`no captured text for the skill ${name}`);
  return text;
}
