import { existsSync } from "node:fs";
import { join } from "node:path";
import { Exit } from "@r5n/cli-core";
import { ARI_DIRECTORY, readConfig } from "../store";
import { grantTrust, needsTrust, trustStatus } from "./status";

export async function carryTrust<T>(root: string, edit: () => T | Promise<T>): Promise<T> {
  const standing = hadStanding(root);
  const result = await edit();
  if (standing) recordAfterEdit(root);
  return result;
}

function hadStanding(root: string): boolean {
  if (!existsSync(join(root, ARI_DIRECTORY))) return true;
  try {
    return !needsTrust(trustStatus(root, readConfig(root)));
  } catch (error) {
    if (error instanceof Exit) return false;
    throw error;
  }
}

function recordAfterEdit(root: string): void {
  try {
    const config = readConfig(root);
    const status = trustStatus(root, config);
    if (needsTrust(status)) grantTrust(root, config, status);
  } catch (error) {
    if (!(error instanceof Exit)) throw error;
  }
}
