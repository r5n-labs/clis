import type { InstallScope } from "../integrations/scope";
import type { Kept } from "./types";

const PROJECT_KEPT: readonly Kept[] = [
  {
    how: "Delete the directory yourself: rm -r .ari; deleting .ari/tasks makes 'ari verify --all' report every done task that it held, and 'ari verify --base' the ones that the deleting commit dropped",
    what: ".ari/: tasks, knowledge, configuration and routing, packs",
  },
  { how: "Delete the lines from <!-- ari:begin --> to <!-- ari:end --> by hand", what: "The AGENTS.md block" },
  {
    how: 'Delete the directory yourself: rm -r "$(git rev-parse --git-path ari)"',
    what: "Journals, the active-task pointer and the sleep ledger under the git directory",
  },
  {
    how: "Run 'ari approve --config --revoke' in this repository: it removes the trust in the current commands; the repository's file under ~/.ari/trust/repositories/ holds any other commands trusted in its worktrees",
    what: "The trust record for this repository on this machine",
  },
];

const USER_KEPT: readonly Kept[] = [
  {
    how: "Delete the directory yourself: rm -r ~/.ari",
    what: "~/.ari: the trust records, the permission of 'ari install --presence' and the receipts of anything still installed",
  },
];

export function keptByUninstall(scope: InstallScope): readonly Kept[] {
  return scope === "project" ? PROJECT_KEPT : USER_KEPT;
}
