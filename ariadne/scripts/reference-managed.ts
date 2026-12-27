import fs from "node:fs";
import { dirname, join } from "node:path";
import { fenceFiles } from "./fence";
import { requireInside, requireOwnHome } from "./own-home";
import { type Ask, answersTo } from "./reference-git";
import { installationActs } from "./reference-installation";
import { inputFile, inputLines, inputs, loadSource, plain, type Query } from "./reference-kit";
import { answeredAtHome, setupActs } from "./reference-setup";
import { answered, filesUnder, TEMPORARY_NAME, withoutReasons } from "./reference-store";
import { uninstallActs } from "./reference-uninstall";

type Step = [name: string, ...args: never[]];
type Act = (...args: never[]) => unknown;
type Adapter = { name: string; file: string };
type View = { read(base: string, file: string): string | null };

const FILES = "files";
const PROJECT = `${FILES}/project`;
const STATE = `${FILES}/state`;
const HOME = `${FILES}/home`;
const USER_AGENTS = ["claude", "codex", "gemini", "cursor", "copilot"];
const PERMISSIONS = 0o777;
const OCTAL = 8;

const attempt = (run: () => void): void => {
  try {
    run();
  } catch (error) {
    if (!(error instanceof Error && "code" in error)) throw error;
  }
};

export async function managedActs(root: string): Promise<Record<string, Act>> {
  const install = await loadSource("services/hooks/install.ts");
  const user = await loadSource("services/hooks/user-hooks.ts");
  const receipts = await loadSource("services/hooks/install-receipt.ts");
  const keys = await loadSource("services/hooks/settings-keys.ts");
  const managed = await loadSource("services/integrations/managed-file.ts");
  const views = await loadSource("services/integrations/file-view.ts");
  const { canonicalOverlayView } = await loadSource("services/uninstall/user.ts");
  const agents = await loadSource("services/agents-md.ts");
  const { hookAdapter } = await loadSource("services/hooks/registry.ts");
  const { settingsText } = await loadSource("services/hooks/settings-file.ts");
  const [project, state, home] = [join(root, PROJECT), join(root, STATE), join(root, HOME)];
  const env = { HOME: home };
  requireOwnHome(root, { ...process.env, ...env });
  for (const agent of USER_AGENTS) {
    const { file, receipts: kept } = user.userHooksFile(agent, env);
    for (const path of [file, kept.directory]) requireInside(root, path);
  }
  const place = (path: string): string => join(root, path);
  const viewOf = (name: string) => {
    if (name === "disk") return views.diskView;
    if (name === "links") return views.linkSafeView;
    return name === "canonical" ? canonicalOverlayView() : views.overlayView();
  };
  const text = (adapter: Adapter): string | null => settingsText(project, adapter.file);
  return {
    ...(await installationActs(root, home)),
    ...(await setupActs({ home, project, root, state }, viewOf)),
    ...(await uninstallActs({ home, project, root })),
    agentsBlock: () => agents.upsertAgentsBlock(project).action,
    configure: (pack, setup) => agents.initialiseConfig(project, pack, setup),
    edit: (path, from: string, to: string) =>
      attempt(() => {
        const before = fs.readFileSync(place(path), "utf8");
        const at = before.indexOf(from);
        if (at >= 0) fs.writeFileSync(place(path), before.slice(0, at) + to + before.slice(at + from.length));
      }),
    forgetKeys: (file) => keys.forgetKeys(state, file),
    inspect: (store) => receipts.inspectReceipts(state, store),
    install: (agent) => install.installAgentHooks(project, hookAdapter(agent), state),
    installed: (agent) => install.agentHooksInstalled(project, hookAdapter(agent)),
    installUser: (agent) => managed.installManagedFile(user.userHooksFile(agent, env)),
    link: (path, target: string) => fs.symlinkSync(target.replace("<root>", root), place(path)),
    makeDirectory: (path) => attempt(() => fs.mkdirSync(place(path), { recursive: true })),
    mode: (path) => (fs.statSync(place(path)).mode & PERMISSIONS).toString(OCTAL),
    pending: (agent) => install.settingsPending(hookAdapter(agent), text(hookAdapter(agent))),
    plan: (agent) => install.planHookFile(hookAdapter(agent), text(hookAdapter(agent))),
    put: (path, given: string) => {
      attempt(() => fs.mkdirSync(dirname(place(path)), { recursive: true }));
      attempt(() => fs.writeFileSync(place(path), given));
    },
    readReceipt: (file, store) => receipts.readReceipt(state, file, store),
    recordedKeys: (file) => keys.recordedKeys(state, file),
    recordKeys: (file, given) => keys.recordKeys(state, file, given),
    remove: (path) => fs.rmSync(place(path), { force: true, recursive: true }),
    removeAgent: (agent, view, forget) => {
      const seen: View = viewOf(view);
      const removed = install.removeAgentHooks(project, hookAdapter(agent), state, seen, forget);
      return { removed, text: seen.read(project, hookAdapter(agent).file) };
    },
    removeLink: (agent, held, view, forget) =>
      managed.removeManagedLink(user.userHooksFile(agent, env), held, viewOf(view), forget),
    removeUser: (agent, view, forget) => {
      const seen: View = viewOf(view);
      const file = user.userHooksFile(agent, env);
      const removed = managed.removeManagedFile(file, seen, forget);
      return { removed, text: seen.read(file.base, file.file) };
    },
    tryLink: (path, target: string) => attempt(() => fs.symlinkSync(target.replace("<root>", root), place(path))),
    twoWays: (name, path, other, given) => {
      const view = viewOf(name);
      view.write(root, path, given);
      const written = view.read(root, other);
      view.remove(root, path);
      return [written, view.read(root, other)];
    },
    uninstall: (agent) => install.uninstallAgentHooks(project, hookAdapter(agent), state),
    userPath: (agent) => user.userHookPath(agent, env),
    userState: (agent) => managed.managedState(user.userHooksFile(agent, env)),
    writeReceipt: (file, receipt, store) => receipts.writeReceipt(state, file, receipt, store),
  };
}

async function gitAsks(): Promise<Record<string, Ask>> {
  const git = await loadSource("services/hooks/git.ts");
  const text = (value: unknown): string => JSON.stringify(value);
  return {
    gitHookManager: async (root: string) => text(await git.gitHookManager(root)),
    gitHooksDirectory: async (root: string) => git.gitHooksDirectory(root),
    gitHooksInstalled: async (root: string) => text(await git.gitHooksInstalled(root)),
    hookFile: (root: string, path: string) => {
      const file = join(root, path);
      if (!fs.existsSync(file)) return null;
      return [fs.readFileSync(file, "utf8"), (fs.statSync(file).mode & PERMISSIONS).toString(OCTAL)];
    },
    hookManagerFile: (root: string) => git.hookManagerFile(root),
    installGitHooks: async (root: string) => text((await git.installGitHooks(root)).files),
    planGitHookRemoval: async (root: string) =>
      text((await git.planGitHookRemoval(root)).map(({ action, hook, path }: never) => ({ action, hook, path }))),
    planGitHooks: async (root: string) =>
      text(
        (await git.planGitHooks(root)).map(({ action, hook, path, script }: never) => ({ action, hook, path, script })),
      ),
    uninstallGitHooks: async (root: string) => text((await git.uninstallGitHooks(root)).files),
  };
}

export const managedQueries: Record<string, Query> = {
  "agents-blocks": async () => {
    const { agentsBlockText } = await loadSource("services/agents-md.ts");
    return inputLines((text: string | null) => {
      try {
        return `ok ${JSON.stringify(agentsBlockText(text))}`;
      } catch (error) {
        if (!(error instanceof Error && "hint" in error)) throw error;
        return `refused ${JSON.stringify(error.message)} | ${JSON.stringify(error.hint)}`;
      }
    });
  },
  "config-texts": async () => {
    const { configText } = await loadSource("services/agents-md.ts");
    const lines: string[] = [];
    for (const [text, pack, setup] of JSON.parse(inputFile(0)) as [string | null, string | null, string[] | null][])
      lines.push(withoutReasons(await answered(() => configText(text, pack, setup))));
    return lines.join("\n");
  },
  "git-hooks": async () => answersTo(await gitAsks()),
  managed: async () => {
    const root = process.cwd();
    const steps = JSON.parse(inputFile(0)) as Step[];
    const told = answeredAtHome(root, join(root, HOME), steps);
    if (told !== null) return told;
    const requireUnfenced = fenceFiles(root);
    const known = await managedActs(root);
    const lines: string[] = [];
    for (const [name, ...args] of steps) {
      const act = known[name];
      if (!act) throw new Error(`No step ${name}`);
      lines.push(`${name} ${JSON.stringify(args)}`, withoutReasons(await answered(() => act(...args))));
      requireUnfenced();
    }
    return plain([...lines, ...filesUnder(root, FILES)].join("\n")).replaceAll(TEMPORARY_NAME, "/<temporary>");
  },
  "receipt-race": async () => {
    const [state = "", name = "", rounds = ""] = inputs;
    const { writeReceipt } = await loadSource("services/hooks/install-receipt.ts");
    for (let round = 0; round < Number(rounds); round += 1)
      writeReceipt(state, `${name}-${round}`, { installed: name, original: null }, "race.json");
    return "";
  },
  "recorded-keys": async () => {
    const { missingKeys, plannedKeys, withoutRecordedKeys } = await loadSource("services/hooks/settings-keys.ts");
    const pairs = JSON.parse(inputFile(0)) as [settings: object, recorded: object][];
    return pairs
      .map(([settings, recorded]) => [
        withoutRecordedKeys(settings, recorded),
        missingKeys(recorded, settings),
        plannedKeys(recorded, null, settings),
        plannedKeys(recorded, "{}", settings).map(({ action }: { action: string }) => action),
      ])
      .map((answers) => JSON.stringify(answers))
      .join("\n");
  },
  scopes: async () => {
    const scope = await loadSource("services/integrations/scope.ts");
    const lines = [undefined, "project", "user", "", "Project"].map((name) =>
      answered(() => scope.requireScope(name)).then((line) => line),
    );
    const shown = ["project", "user"].map((name) => scope.displayPath(name, "a/b"));
    const bases = ["project", "user"].map(async (name) => {
      const { base, receipts } = await scope.scopeBase(name, join(process.cwd(), "repository/deep"));
      return `${base} ${receipts}`;
    });
    return plain([...(await Promise.all(lines)), ...shown, ...(await Promise.all(bases))].join("\n"));
  },
};
