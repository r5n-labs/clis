import fs from "node:fs";
import { dirname, join } from "node:path";
import { requireInside } from "./own-home";
import { installationGuard } from "./reference-installation";
import { loadSource } from "./reference-kit";

type Act = (...args: never[]) => unknown;
type Variables = Record<string, string>;
type Scope = "project" | "user";
type Places = { root: string; project: string; home: string };

const PROGRAMS = "files/bin";
const EVERYTHING = "-";
const MODES: Readonly<Record<string, readonly string[]>> = {
  apply: ["apply"],
  both: ["preview", "apply"],
  preview: ["preview"],
};

const named = (words: string): string[] | undefined => (words === EVERYTHING ? undefined : words.split(","));

export async function uninstallActs({ home, project, root }: Places): Promise<Record<string, Act>> {
  const { executeUninstall } = await loadSource("services/uninstall/execute.ts");
  const { keptByUninstall } = await loadSource("services/uninstall/kept.ts");
  const { planUninstall, requireScopeFits, uninstallBases } = await loadSource("services/uninstall/plan.ts");
  const { installAgentHooks } = await loadSource("services/hooks/install.ts");
  const { installGitHooks } = await loadSource("services/hooks/git.ts");
  const { hookAdapter } = await loadSource("services/hooks/registry.ts");
  const { stateDirectory } = await loadSource("services/store.ts");
  const guard = await installationGuard();
  const guarded = async (given: Variables, run: () => unknown): Promise<unknown> => {
    const placed = Object.entries(given).map(([name, value]) => [name, value.replaceAll("<root>", root)]);
    const env = { HOME: home, PATH: join(root, PROGRAMS), TMPDIR: root, ...Object.fromEntries(placed) };
    guard(root, env);
    const before = process.env;
    process.env = { ...before, ...env, PATH: `${env.PATH}:${before.PATH}` };
    try {
      return await run();
    } finally {
      process.env = before;
    }
  };
  return {
    installGitHooksHere: () => guarded({}, async () => (await installGitHooks(project)).files),
    installHere: (agent) =>
      guarded({}, async () => installAgentHooks(project, hookAdapter(agent), await stateDirectory(project))),
    keptBy: (scope: Scope) => keptByUninstall(scope),
    putHere: (path: string, text: string) => {
      const place = join(root, path);
      requireInside(root, place);
      fs.mkdirSync(dirname(place), { recursive: true });
      fs.writeFileSync(place, text.replaceAll("<root>", root));
    },
    uninstallFrom: (scope: Scope, agents: string, kinds: string, mode: string, env: Variables = {}) =>
      guarded(env, async () => {
        const only = named(kinds);
        const selection = { agents: named(agents), kinds: only === undefined ? undefined : new Set(only), scope };
        requireScopeFits(selection);
        const where = scope === "project" ? project : null;
        const bases = await uninstallBases(where, scope);
        const plan = await planUninstall(where, selection, bases);
        const rows: unknown[] = [];
        for (const each of MODES[mode] ?? []) rows.push(await executeUninstall(where, plan, bases, each));
        return { clearsState: plan.clearsState, rows, targets: plan.targets };
      }),
  };
}
