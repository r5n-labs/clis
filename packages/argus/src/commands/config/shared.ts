import { args } from "@r5n/cli-core";
import { ConfigEditor } from "../../config/ConfigEditor";
import { validateStringOptions } from "../options";
import { ConfigActions } from "./ConfigActions";

export const configArgs = args({
  config: { type: "string", description: "Configuration file (defaults to discovered .argus/config.json)" },
});

export function configActions(values: { config?: string; file?: string }, interactive: boolean): ConfigActions {
  validateStringOptions(values, ["config", "file"]);
  return new ConfigActions(new ConfigEditor(values.config), interactive);
}
