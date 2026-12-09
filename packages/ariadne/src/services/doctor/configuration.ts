import { existsSync } from "node:fs";
import { join } from "node:path";
import { Exit } from "@r5n/cli-core";
import type { AriConfig } from "../../domain/types";
import { ARI_DIRECTORY, CONFIG_PATH, readConfig } from "../store";
import { TRUST_ENVIRONMENT_VARIABLE, trustedByEnvironment, trustStatus } from "../trust/status";
import { type DoctorCheck, fail, pass, warn } from "./result";

export type ConfigurationResult = { check: DoctorCheck; config: AriConfig | null; skipReason: string | null };

const NAME = "configuration";
const TRUST = "trust";
const INIT_COMMAND = "ari install";
const DOCTOR_COMMAND = "ari doctor";
const DIGEST_CHARACTERS = 12;

export function checkConfiguration(root: string): ConfigurationResult {
  if (!existsSync(join(root, ARI_DIRECTORY))) {
    return {
      check: fail(NAME, "ari is not set up in this repository: .ari/ does not exist", INIT_COMMAND),
      config: null,
      skipReason: "ari is not set up in this repository",
    };
  }
  try {
    const config = readConfig(root);
    if (!existsSync(join(root, CONFIG_PATH))) {
      return {
        check: warn(NAME, `${CONFIG_PATH} is missing, so the defaults apply`, INIT_COMMAND),
        config,
        skipReason: null,
      };
    }
    return { check: pass(NAME, `${CONFIG_PATH} is valid (pack ${config.pack})`), config, skipReason: null };
  } catch (error) {
    if (!(error instanceof Exit)) throw error;
    return {
      check: fail(NAME, error.message, `Fix ${CONFIG_PATH} by hand, then run '${DOCTOR_COMMAND}' again`),
      config: null,
      skipReason: "the configuration is not valid",
    };
  }
}

export function checkTrust(root: string, config: AriConfig): DoctorCheck {
  const status = trustStatus(root, config);
  const environment = trustedByEnvironment();
  switch (status.state) {
    case "not-required":
      return pass(TRUST, "the configuration starts no commands, so nothing needs trust");
    case "trusted":
      return pass(
        TRUST,
        `trusted since ${status.trustedAt} (configuration ${status.sha256.slice(0, DIGEST_CHARACTERS)})`,
      );
    case "untrusted":
    case "changed": {
      const why =
        status.state === "changed"
          ? `the commands changed since ${status.trustedAt}`
          : "nobody has trusted them on this machine";
      if (environment) {
        return pass(TRUST, `${why}, but ${TRUST_ENVIRONMENT_VARIABLE}=1 lets ari run them`);
      }
      return warn(
        TRUST,
        `${status.commands.length} configured command(s) are not trusted: ${why}, so ari run, ari review and command gates refuse to start them`,
        "ari approve --config",
      );
    }
  }
}
