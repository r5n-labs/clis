import { UsageError } from "@r5n/cli-core";
import { PROMPT_PLACEHOLDER } from "../../domain/agents-config";
import type { AgentConfig, AgentRole } from "../../domain/types";

export type PresetRole = AgentRole | "both";
export type AgentPreset = {
  name: string;
  label: string;
  binary: string;
  command: string[];
  reviewCommand: string[] | null;
  modelFlag: string;
};

export const PRESET_ROLES: readonly PresetRole[] = ["task", "review", "both"];

const MODEL_FLAG = "--model";

export const AGENT_PRESETS: readonly AgentPreset[] = [
  {
    binary: "claude",
    command: ["claude", "-p", PROMPT_PLACEHOLDER, "--permission-mode", "acceptEdits"],
    label: "Claude Code",
    modelFlag: MODEL_FLAG,
    name: "claude",
    reviewCommand: [
      "claude",
      "-p",
      PROMPT_PLACEHOLDER,
      "--tools",
      "Read,Grep,Glob",
      "--permission-mode",
      "dontAsk",
      "--strict-mcp-config",
    ],
  },
  {
    binary: "codex",
    command: ["codex", "exec", "--sandbox", "workspace-write", PROMPT_PLACEHOLDER],
    label: "Codex CLI",
    modelFlag: MODEL_FLAG,
    name: "codex",
    reviewCommand: ["codex", "exec", "--sandbox", "read-only", PROMPT_PLACEHOLDER],
  },
  {
    binary: "gemini",
    command: ["gemini", "--approval-mode", "auto_edit", "-p", PROMPT_PLACEHOLDER],
    label: "Gemini CLI",
    modelFlag: MODEL_FLAG,
    name: "gemini",
    reviewCommand: ["gemini", "--approval-mode", "plan", "-p", PROMPT_PLACEHOLDER],
  },
  {
    binary: "opencode",
    command: ["opencode", "run", "--standalone", "--agent", "build", PROMPT_PLACEHOLDER],
    label: "OpenCode",
    modelFlag: MODEL_FLAG,
    name: "opencode",
    reviewCommand: null,
  },
];

export function requirePreset(name: string): AgentPreset {
  const preset = AGENT_PRESETS.find((candidate) => candidate.name === name);
  if (preset !== undefined) return preset;
  throw new UsageError(
    `ari has no agent preset "${name}"`,
    `Choose one of: ${AGENT_PRESETS.map((candidate) => candidate.name).join(", ")}, or add the agent to .ari/config.json yourself`,
  );
}

export function requirePresetRole(value: string | undefined): PresetRole {
  const role = value ?? "task";
  const known = PRESET_ROLES.find((candidate) => candidate === role);
  if (known !== undefined) return known;
  throw new UsageError(`Unknown role "${role}"`, `Choose one of: ${PRESET_ROLES.join(", ")}`);
}

export function presetRoles(preset: AgentPreset): readonly PresetRole[] {
  return preset.reviewCommand === null ? ["task"] : PRESET_ROLES;
}

export function isTaskOnlyPreset(name: string): boolean {
  return AGENT_PRESETS.some((preset) => preset.name === name && preset.reviewCommand === null);
}

export function taskOnlyPresetError(name: string, subject: string): UsageError {
  const label = AGENT_PRESETS.find((preset) => preset.name === name)?.label ?? name;
  const reviewers = AGENT_PRESETS.filter((preset) => preset.reviewCommand !== null).map((preset) => preset.name);
  return new UsageError(
    `${subject}: the ${name} preset offers the task role only, because ${label} has no read-only mode, so ari does not offer it as a reviewer`,
    `Use ${name} for tasks and review with one of: ${reviewers.join(", ")}, or write a reviewer entry for ${name} in .ari/config.json yourself`,
  );
}

export function presetEntry(preset: AgentPreset, role: PresetRole, model: string | undefined): AgentConfig {
  const models = model === undefined ? {} : { model };
  if (role === "task") return { command: preset.command, ...models, modelFlag: preset.modelFlag, roles: ["task"] };
  const reviewCommand = preset.reviewCommand;
  if (reviewCommand === null) throw taskOnlyPresetError(preset.name, `--role ${role}`);
  if (role === "review") return { command: reviewCommand, ...models, modelFlag: preset.modelFlag, roles: ["review"] };
  return { command: preset.command, reviewCommand, ...models, modelFlag: preset.modelFlag, roles: ["task", "review"] };
}
