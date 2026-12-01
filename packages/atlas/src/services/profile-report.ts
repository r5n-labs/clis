import { color } from "@r5n/cli-core";
import type { ConfigLayer, LoadedAtlasConfig, ProfileConfig } from "../types";
import { resolveExportFile } from "./config";

export type ProfileSummary = {
  name: string;
  description: string | null;
  layer: ConfigLayer;
  path: string;
  shadows: string | null;
};

export type ProfileListReport = {
  globalPath: string | null;
  projectPath: string | null;
  defaults: { profiles: string[]; exportFile: string };
  profiles: ProfileSummary[];
};

export type ProfileShowReport = Omit<ProfileSummary, "description"> & { profile: ProfileConfig };

const JSON_INDENT = 2;

export function listProfiles(loaded: LoadedAtlasConfig): ProfileListReport {
  const names = Object.keys(loaded.config.profiles).sort();

  return {
    defaults: { exportFile: resolveExportFile(loaded), profiles: loaded.config.defaults?.profiles ?? [] },
    globalPath: loaded.globalPath ?? null,
    profiles: names.flatMap((name) => {
      const summary = summarise(loaded, name);
      return summary ? [summary] : [];
    }),
    projectPath: loaded.projectPath ?? null,
  };
}

export function showProfile(loaded: LoadedAtlasConfig, name: string): ProfileShowReport | undefined {
  const summary = summarise(loaded, name);
  const profile = Object.hasOwn(loaded.config.profiles, name) ? loaded.config.profiles[name] : undefined;
  if (!summary || !profile) return undefined;

  const { description: _description, ...source } = summary;
  return { ...source, profile };
}

export function renderProfileList(report: ProfileListReport): string {
  const profiles =
    report.profiles.length === 0
      ? ["No Atlas profiles configured"]
      : report.profiles.map((profile) => {
          const description = profile.description ? color.dim(` - ${profile.description}`) : "";
          return `${color.cyan(profile.name)}${description}${color.dim(` (${profile.layer})`)}`;
        });

  return [...profiles, "", ...renderSources(report)].join("\n");
}

export function renderProfile(report: ProfileShowReport): string {
  const shadows = report.shadows ? `, overrides ${report.shadows}` : "";
  return [
    `${color.bold(report.name)} ${color.dim(`(${report.layer}: ${report.path}${shadows})`)}`,
    JSON.stringify(report.profile, null, JSON_INDENT),
  ].join("\n");
}

function renderSources(report: ProfileListReport): string[] {
  const defaults = report.defaults.profiles.length > 0 ? report.defaults.profiles.join(", ") : "none";
  return [
    color.dim(`Global config: ${report.globalPath ?? "none"}`),
    color.dim(`Project config: ${report.projectPath ?? "none"}`),
    color.dim(`Default profiles: ${defaults}`),
    color.dim(`Export file: ${report.defaults.exportFile}`),
  ];
}

function summarise(loaded: LoadedAtlasConfig, name: string): ProfileSummary | undefined {
  const profile = Object.hasOwn(loaded.config.profiles, name) ? loaded.config.profiles[name] : undefined;
  const source = Object.hasOwn(loaded.profileSources, name) ? loaded.profileSources[name] : undefined;
  if (!profile || !source) return undefined;

  return {
    description: profile.description ?? null,
    layer: source.layer,
    name,
    path: source.path,
    shadows: source.shadows ?? null,
  };
}
