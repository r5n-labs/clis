import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { requireInside, requireOwnHome } from "./own-home";
import { setupChecks } from "./reference-doctor";
import { installationGuard } from "./reference-installation";
import { inputLines, loadSource, outcome, type Query } from "./reference-kit";

type Act = (...args: never[]) => unknown;
type View = { read(base: string, file: string): string | null };
type Managed = { base: string; file: string };
type Places = { root: string; project: string; state: string; home: string };
type Scope = "project" | "user";
type Input = { agent: string | null; userCopy?: boolean; workspace: boolean; worktree?: boolean };
type Finding = { file: string; line: string };
type Unreadable = { file: string; reason: string };
type Check = { detail: string; hint: string | null; name: string; status: "ok" | "warn" | "fail" };

const OCTAL = 8;
const UNREADABLE = "cannot be read: ";
const GIT_STATE = ".git/ari";
const WORKTREE_STATE = ".git/worktrees/tree/ari";
const HOME_ACTS: ReadonlySet<unknown> = new Set(["claudeState", "hidden"]);

const withoutWords = ({ file, reason }: Unreadable): Unreadable => ({
  file,
  reason: file.endsWith("/user-install.json") && reason.startsWith(UNREADABLE) ? `${UNREADABLE}<words>` : reason,
});

export const variable = (name: string, value: string | null): void => {
  const { [name]: _before, ...rest } = process.env;
  process.env = value === null ? rest : { ...rest, [name]: value };
};

export function answeredAtHome(root: string, home: string, steps: readonly unknown[][]): string | null {
  if (homedir() === home || !steps.some((step) => step.some((word) => HOME_ACTS.has(word)))) return null;
  requireInside(root, home);
  const env = { ...process.env, BUN_RUNTIME_TRANSPILER_CACHE_PATH: "0", HOME: home, TMPDIR: root };
  const { exitCode, stdout } = Bun.spawnSync([process.execPath, ...process.execArgv, ...process.argv.slice(1)], {
    env,
    stderr: "inherit",
  });
  if (exitCode !== 0) throw new Error("The query failed at the home of the story");
  return stdout.toString();
}

export async function setupActs(places: Places, viewOf: (name: string) => View): Promise<Record<string, Act>> {
  const { home, project, root, state } = places;
  const files = await loadSource("services/integrations/managed-file.ts");
  const claude = await loadSource("services/legacy/claude-state.ts");
  const detect = await loadSource("services/legacy/detect.ts");
  const mcp = await loadSource("services/legacy/mcp.ts");
  const skills = await loadSource("services/legacy/skills.ts");
  const manifest = await loadSource("services/install/user-manifest.ts");
  const skill = await loadSource("services/install/user-skill.ts");
  const directories = await loadSource("services/install/user-directories.ts");
  const check = await loadSource("services/setup-check/check.ts");
  const { setupReader } = await loadSource("services/setup-check/reader.ts");
  const text = await loadSource("services/setup-check/text.ts");
  const instructions = await loadSource("services/doctor/instructions.ts");
  const trust = await loadSource("services/trust/status.ts");
  const { readConfig } = await loadSource("services/store.ts");
  const { gitHookScript } = await loadSource("services/hooks/git.ts");
  const { version } = await loadSource("../package.json");
  variable("HOME", home);
  let env: Record<string, string> = { HOME: home };
  const guard = await installationGuard();
  const requireUserFiles = (): void => {
    requireOwnHome(root);
    guard(root, { TMPDIR: root, ...env });
  };
  requireUserFiles();
  const scopeOf = (scope: Scope) =>
    scope === "project"
      ? { base: project, receipts: state, scope }
      : { base: home, receipts: join(home, ".ari/receipts"), scope };
  const removed = (file: Managed, view: string, forget: boolean) => {
    const seen = viewOf(view);
    const outcome = files.removeManagedFile(file, seen, forget);
    return { removed: outcome, text: seen.read(file.base, file.file) };
  };
  const oldSkill = (agent: string, scope: Scope, name: string) => {
    const target = skills.legacySkillTarget(agent);
    const path = skills.legacySkillPath(target, name);
    return skills.legacySkillFiles(target, scopeOf(scope)).find(({ file }: Managed) => file === path);
  };
  const workspaceOf = (worktree: boolean) => ({
    config: readConfig(project),
    drift: null,
    local: join(project, GIT_STATE, "local"),
    mainCheckout: project,
    root: project,
    state: join(project, worktree ? WORKTREE_STATE : GIT_STATE),
    task: null,
  });
  const acts: Record<string, Act> = {
    ...(await setupChecks({ home, project, state })),
    chmod: (path, mode: string) => chmodSync(join(root, path), Number.parseInt(mode, OCTAL)),
    claudeState: () => {
      const servers = claude.claudeStateServers(env);
      return { fixes: claude.claudeStateFixes(servers), servers };
    },
    detectLegacy: (scope) => {
      const findings = detect.detectLegacy(scopeOf(scope).base, scope);
      const command = detect.legacyUninstallCommand(findings);
      return { command, findings, found: detect.hasLegacy(findings), reason: detect.legacyReason(findings) };
    },
    emptyDirectories: (scope, directory) => skills.removeEmptyDirectories(scopeOf(scope).base, directory),
    fill: (path, text: string, size) => writeFileSync(join(root, path), text.padEnd(size)),
    gitHook: (name, mode: string) => {
      const path = join(project, ".git/hooks", name);
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, gitHookScript(name));
      chmodSync(path, Number.parseInt(mode, OCTAL));
    },
    hidden: (path) =>
      instructions
        .hiddenInstructions(join(root, path), env)
        .map((found: Finding) => [found, instructions.hiddenText(found), instructions.hiddenFix(found)]),
    installSkill: (name) => files.installManagedFile(skill.userSkillFile(name, env)),
    legacyMcp: (agent, scope) => {
      const target = mcp.legacyMcpTarget(agent);
      const file = target === undefined ? null : mcp.legacyMcpFile(target, scopeOf(scope));
      return file === null ? null : { file: file.file, label: target.label, managed: files.managedState(file) };
    },
    legacySkills: (agent, scope) => {
      const target = skills.legacySkillTarget(agent);
      if (target === undefined) return null;
      const found = skills.legacySkillFiles(target, scopeOf(scope));
      return found.map((file: Managed) => [file.file, files.managedState(file), skills.skillPlace(file, agent)]);
    },
    manifest: () => manifest.readUserManifest(env),
    missingDirectories: (paths: string[]) =>
      directories.missingDirectories(
        paths.map((path) => join(root, path)),
        env,
      ),
    probes: (scopes, { agent, userCopy, workspace, worktree }: Input) => {
      const input = { agent, env, userCopy, workspace: workspace ? workspaceOf(worktree === true) : null };
      const { findings, unreadable } = check.runSetupProbes(input, scopes);
      const own = (line: string): string => line.replaceAll(`this is ${version}`, "this is <version>");
      const shown = {
        findings,
        line: text.setupLine(findings),
        notice: text.setupNotice(findings, project),
        unreadable: unreadable.map(withoutWords),
      };
      return JSON.parse(own(JSON.stringify(shown)));
    },
    readSetup: (budget, paths: string[]) => {
      const reader = setupReader(budget);
      const texts = paths.map((path) => outcome(() => reader.text(join(root, path)))?.startsWith("ok"));
      return { texts, unreadable: reader.unreadable };
    },
    recordDirectories: (paths: string[]) =>
      directories.recordCreatedDirectories(
        paths.map((path) => join(root, path)),
        env,
      ),
    removeCreated: (paths: string[]) => directories.removeEmptyCreated(paths.map((path) => join(root, path))),
    removeManifest: () => manifest.removeUserManifest(env),
    removeMcp: (agent, scope, view, forget) =>
      removed(mcp.legacyMcpFile(mcp.legacyMcpTarget(agent), scopeOf(scope)), view, forget),
    removeOldSkill: (agent, scope, name, view, forget) => removed(oldSkill(agent, scope, name), view, forget),
    removeSkill: (name, view, forget) => removed(skill.userSkillFile(name, env), view, forget),
    rewriteManifest: (agents, wanted) => {
      const read = manifest.readUserManifest(env);
      if (read !== null) manifest.rewriteUserManifest({ ...read, agents, skills: wanted }, env);
    },
    show: (path) => (existsSync(join(root, path)) ? readFileSync(join(root, path), "utf8") : null),
    takeDirectories: () => directories.takeCreatedDirectories(env),
    trust: () => {
      const config = readConfig(project);
      trust.grantTrust(project, config, trust.trustStatus(project, config));
    },
    userSkill: (name) => [skill.userSkillPath(name, env), files.managedState(skill.userSkillFile(name, env))],
    with: (name: string, value: string, act: string, ...args) => {
      const before = env;
      const was = process.env[name] ?? null;
      const given = value.replace("<root>", root);
      try {
        env = { ...env, [name]: given };
        variable(name, given);
        requireUserFiles();
        return acts[act]?.(...args);
      } finally {
        env = before;
        variable(name, was);
      }
    },
    writeManifest: (agents, wanted, ariVersion, now) => {
      const current = { agents, skills: wanted, ariVersion, schema: manifest.USER_MANIFEST_SCHEMA };
      return [manifest.manifestAction(current, env), manifest.writeUserManifest(current, new Date(now), env)];
    },
  };
  return acts;
}

export const setupQueries: Record<string, Query> = {
  "colour-switches": async () => {
    const { supportsColour } = await loadSource("../../core/src/util/color.ts");
    return inputLines(([refused, forced, isTTY]: [string | null, string | null, boolean]) => {
      variable("NO_COLOR", refused);
      variable("FORCE_COLOR", forced);
      return String(supportsColour({ isTTY }));
    });
  },
  "doctor-renders": async () => {
    variable("FORCE_COLOR", "1");
    variable("NO_COLOR", null);
    const { renderChecks, renderDoctor } = await loadSource("commands/doctor-render.ts");
    const { countChecks } = await loadSource("services/doctor/result.ts");
    return inputLines(([checks, skipped]: [Check[], { name: string; reason: string }[]]) => {
      const summary = countChecks(checks);
      return JSON.stringify([renderChecks(checks), renderDoctor({ checks, skipped, summary } as never)]);
    });
  },
  "toml-blocks": async () => {
    const { hasTomlBlock, withoutTomlBlock } = await loadSource("services/legacy/toml-block.ts");
    return inputLines((text: string) => `${hasTomlBlock(text)} ${outcome(() => withoutTomlBlock("a.toml", text))}`);
  },
  "user-skill": async () => {
    const skill = await loadSource("services/install/user-skill.ts");
    const shown = skill.USER_SKILLS.map((name: string) => [
      name,
      skill.USER_SKILL_LABELS[name],
      skill.USER_SKILL_READERS[name],
    ]);
    return JSON.stringify([shown, skill.isUserSkill(skill.USER_SKILL_TEXT), skill.USER_SKILL_TEXT]);
  },
};
