import { args } from "@r5n/cli-core";
import { DEFAULT_DRAIN_GROUP } from "./drain-group";

export const groupArg = args({
  group: {
    default: DEFAULT_DRAIN_GROUP,
    description: "Runner group that drained runners move into; no repository may use it",
    type: "string",
  },
});
