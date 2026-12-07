import { userInfo } from "node:os";
import { isAbsolute } from "node:path";
import { type ConfigManager, Exit } from "@r5n/cli-core";
import { defaultHome, homeOf } from "../../home";
import type { ServiceTarget } from "../../service/control";
import {
  type ServiceDefinition,
  type ServiceKind,
  type ServicePlacement,
  serviceEnvironment,
  serviceKind,
  serviceLabel,
  servicePlacement,
  supervisorLogPath,
} from "../../service/definition";
import type { HydraConfig } from "../../types";

export type ServicePlan = {
  definition: ServiceDefinition;
  home: string;
  kind: ServiceKind;
  placement: ServicePlacement;
  target: ServiceTarget;
};

export function planService(config: ConfigManager<HydraConfig>): ServicePlan {
  const kind = serviceKind();
  if (!kind) {
    throw new Exit(
      `Hydra installs a service on macOS and Linux, not on ${process.platform}`,
      "Run hydra supervise under your own process manager",
      undefined,
      { tag: "ServiceUnsupported" },
    );
  }
  const entry = process.argv[1];
  if (!entry || !isAbsolute(entry)) {
    throw new Exit("Cannot tell which Hydra script to run", "Run hydra by the path it was installed at", undefined, {
      tag: "ServiceEntryUnknown",
    });
  }

  const home = homeOf(config);
  const label = serviceLabel(home, defaultHome(process.env));
  const placement = servicePlacement(kind, label);
  const definition: ServiceDefinition = {
    arguments: [process.execPath, entry, "supervise", "--home", home],
    environment: serviceEnvironment(process.env),
    label,
    logPath: supervisorLogPath(home),
    userName: userInfo().username,
  };
  return { definition, home, kind, placement, target: { kind, label, path: placement.path, uid: userInfo().uid } };
}
