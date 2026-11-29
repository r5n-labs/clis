import { appleContainerDriver } from "./apple-container";
import type { DriverSet } from "./types";

export function builtInDrivers(): DriverSet {
  return { "apple-container": appleContainerDriver() };
}
