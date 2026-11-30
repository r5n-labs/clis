import { appleContainerDriver } from "./apple-container";
import { tartDriver } from "./tart";
import type { DriverSet } from "./types";

export function builtInDrivers(): DriverSet {
  return { "apple-container": appleContainerDriver(), tart: tartDriver() };
}
