import { existsSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { Exit } from "@r5n/cli-core";
import type { RunSettings } from "../../domain/types";
import { ARI_DIRECTORY, readConfig } from "../store";
import { grantTrust, needsTrust, trustStatus } from "./status";

type Standing = { runSetup: RunSettings["setup"] };

const NO_RUN_SETUP: RunSettings["setup"] = [];

export async function carryTrust<T>(root: string, edit: () => T | Promise<T>): Promise<T> {
  const standing = standingOf(root);
  const result = await edit();
  if (standing !== null) recordAfterEdit(root, standing);
  return result;
}

function standingOf(root: string): Standing | null {
  if (!existsSync(join(root, ARI_DIRECTORY))) return { runSetup: NO_RUN_SETUP };
  try {
    const config = readConfig(root);
    return needsTrust(trustStatus(root, config)) ? null : { runSetup: config.run.setup };
  } catch (error) {
    if (error instanceof Exit) return null;
    throw error;
  }
}

function recordAfterEdit(root: string, standing: Standing): void {
  try {
    const config = readConfig(root);
    if (!isDeepStrictEqual(config.run.setup, standing.runSetup)) return;
    const status = trustStatus(root, config);
    if (needsTrust(status)) grantTrust(root, config, status);
  } catch (error) {
    if (!(error instanceof Exit)) throw error;
  }
}
