import { realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import { type Ask, answersTo } from "./reference-git";
import { inputLines, loadSource, outcome, plain, type Query } from "./reference-kit";

type Shown = Record<string, unknown>;

const ROOT = "<root>";
const COMMAND = "ari hook";
const AGENT_NAMES = ["claude", "codex", "gemini", "cursor", "copilot", "git", "amp", "opencode", "", "Claude"];
const EVENT_NAMES = ["before-edit", "stop", "", "Stop", "beforeEdit", "toString"];
const DECISIONS = [
  { kind: "allow" },
  { kind: "deny", reason: 'no "way"\n<é>' },
  { kind: "block", reason: "" },
  { kind: "context", text: "a\tb\u2028c" },
];

const sortedLines = (log: string): string => log.split("\n").sort().join("\n");

const shownWorkspace = (workspace: Shown | null): Shown | null => {
  if (workspace === null) return null;
  const { config, drift, local, mainCheckout, root, state, task } = workspace as Shown & {
    config: { requireTask: boolean };
    task: { contract: { id: string; scope: string[] }; record: { status: string } } | null;
  };
  const shownTask = task && { id: task.contract.id, scope: task.contract.scope, status: task.record.status };
  return { drift, local, mainCheckout, requireTask: config.requireTask, root, state, task: shownTask };
};

const shownProject = ({ fault, gitDirectories, root, workspace }: Shown): Shown => ({
  fault,
  gitDirectories,
  root,
  workspace: shownWorkspace(workspace as Shown | null),
});

async function asks(): Promise<Record<string, Ask>> {
  const { openActiveWorkspace } = await loadSource("services/hooks/active.ts");
  const { checkScope } = await loadSource("services/hooks/scope.ts");
  const projects = await loadSource("services/hooks/projects.ts");
  const text = (value: unknown): string => JSON.stringify(value);
  return {
    checkScope: async (root: string, staged: boolean) => text(await checkScope(root, { staged })),
    governing: async (root: string, ...paths: string[]) => {
      const finder = projects.projectFinder();
      const answers: unknown[] = [];
      for (const given of paths) {
        const path = given.replace(ROOT, root);
        const governing = (await finder.governing(path)) as Shown[];
        const innermost = (await finder.at(path)) as Shown | null;
        answers.push([given, innermost?.root ?? null, governing.map((project) => project.root)]);
      }
      return text([answers, finder.opened().map(shownProject)]);
    },
    holdsProject: (root: string, path: string) => projects.holdsProject(join(root, path)),
    openActiveWorkspace: async (root: string) => text(shownWorkspace(await openActiveWorkspace(root))),
  };
}

export const hookQueries: Record<string, Query> = {
  "hook-adapters": async () => {
    const { HOOK_ADAPTERS, renderDecision } = await loadSource("services/hooks/adapters.ts");
    const { hookAdapter } = await loadSource("services/hooks/registry.ts");
    const { implementedEvents } = await loadSource("services/hooks/install.ts");
    const { HOOK_EVENTS, PERMISSION_EVENTS, isHookEvent } = await loadSource("services/hooks/types.ts");
    const lines: string[] = [];
    for (const adapter of HOOK_ADAPTERS) {
      const { defaults = {}, file, label, layout, name, support } = adapter;
      lines.push(JSON.stringify([name, label, support, file, layout, defaults, implementedEvents(adapter)]));
      for (const row of adapter.registrations) {
        const { agentEvent, event, matcher, timeoutSeconds } = row;
        lines.push(JSON.stringify([event, agentEvent, matcher, timeoutSeconds, adapter.handler(COMMAND, row)]));
      }
      for (const event of HOOK_EVENTS)
        for (const decision of DECISIONS)
          lines.push(`${name} ${event} ${decision.kind} ${JSON.stringify(renderDecision(adapter, event, decision))}`);
    }
    for (const name of AGENT_NAMES) lines.push(`${name} ${outcome(() => hookAdapter(name).label)}`);
    for (const name of [...HOOK_EVENTS, ...EVENT_NAMES])
      lines.push(`${name} ${isHookEvent(name)} ${PERMISSION_EVENTS.has(name)}`);
    return lines.join("\n");
  },
  "hook-answers": async () => answersTo(await asks(), sortedLines),
  "hook-payloads": async () => {
    const { HOOK_ADAPTERS } = await loadSource("services/hooks/adapters.ts");
    const { HOOK_EVENTS } = await loadSource("services/hooks/types.ts");
    const fallback = join(process.cwd(), "fallback");
    const read = (payload: string): string =>
      HOOK_ADAPTERS.map((adapter: { name: string; parse: (...given: unknown[]) => Shown }) =>
        HOOK_EVENTS.map((event: string) => {
          const parsed = outcome(() => {
            const { command, cwd, paths, tool } = adapter.parse(event, JSON.parse(payload), fallback);
            return [cwd, paths, command, tool];
          });
          return `${adapter.name} ${event} ${parsed}`;
        }).join("; "),
      ).join("; ");
    return plain(inputLines(read)).replaceAll(dirname(realpathSync(process.cwd())), "<above>");
  },
  "path-relations": async () => {
    const { relative } = await import("node:path");
    const { inside } = await loadSource("services/hooks/projects.ts");
    return inputLines(([from, to]: [string, string]) => JSON.stringify([relative(from, to), inside(from, to)]));
  },
};
