import { defineCommand } from "../../define-command";
import { legacyCleanup } from "./cleanup";
import { legacyCreate } from "./create";
import { legacyDeregister } from "./deregister";
import { legacyDrain } from "./drain";
import { legacyHalt } from "./halt";
import { legacyInit } from "./init";
import { legacyInventory } from "./inventory";
import { legacyLogs } from "./logs";
import { legacyProfile } from "./profile";
import { legacyReconcile } from "./reconcile";
import { legacyRemove } from "./remove";
import { legacyStart } from "./start";
import { legacyStatus } from "./status";
import { legacyStop } from "./stop";
import { legacyUpdate } from "./update";
import { legacyWipe } from "./wipe";

export const legacy = defineCommand({
  name: "legacy",
  description: "Run a 0.x fleet of profiles, or drain, stop, deregister and wipe it",
  subcommands: [
    legacyInit,
    legacyCreate,
    legacyStart,
    legacyHalt,
    legacyStatus,
    legacyReconcile,
    legacyLogs,
    legacyCleanup,
    legacyUpdate,
    legacyRemove,
    legacyProfile,
    legacyInventory,
    legacyDrain,
    legacyStop,
    legacyDeregister,
    legacyWipe,
  ],
});
