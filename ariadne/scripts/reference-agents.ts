import { join } from "node:path";
import { type Act, refusal } from "./reference-guard";
import { ownEnvironment } from "./reference-import";
import { checkout, inputFile, inputLines, loadSource, plain, type Query } from "./reference-kit";
import { stepsQuery } from "./reference-memory";
import { memoryCommandActs } from "./reference-memory-commands";
import { withoutReasons } from "./reference-store";

type Preset = { name: string; reviewCommand: string[] | null };
type Ref = { agent: string; model: string | null };
type Described = { commands: Described[]; description: string; name: string; tier: string };
type Option = { default?: unknown };
type Command = Described & { options: Option[]; passthrough: boolean; path: string; positionals: unknown[] };

const WITHHELD = { ARI_RUN: "1", GIT_DIR: "/nowhere", STAND_IN_SECRET: "secret" };

async function agentActs(root: string): Promise<Record<string, Act>> {
  const { readConfig } = await loadSource("services/store.ts");
  const { grantTrust, trustStatus } = await loadSource("services/trust/status.ts");
  const status = () => {
    ownEnvironment();
    return trustStatus(root, readConfig(root));
  };
  return {
    ...(await memoryCommandActs(root)),
    grantTrust: () => grantTrust(root, readConfig(root), status()).state,
    trustState: () => status().state,
  };
}

async function describedCommand(command: Command): Promise<string> {
  if (command.passthrough || command.options.some((option) => option.default !== undefined))
    throw new Error(`${command.path} has parts that the query leaves out`);
  const { stableStringify } = await loadSource("domain/json.ts");
  const { commands: _, passthrough: _passes, path, ...shown } = command;
  return JSON.stringify(JSON.parse(stableStringify({ ...shown, name: path })));
}

export const agentQueries: Record<string, Query> = {
  "agent-commands": stepsQuery({ acts: agentActs, places: [".ari"] }),
  "agent-documents": async () => {
    const { describeCommand } = await import(join(checkout, "packages/core/src/cli/describe.ts"));
    const { agents } = await loadSource("commands/agents.ts");
    const group = describeCommand(agents, "agents") as Command;
    const commands = group.commands as Command[];
    return [group.description, group.tier, ...(await Promise.all(commands.map(describedCommand)))].join("\n");
  },
  "agent-presets": async () => {
    const presets = await loadSource("services/agents/presets.ts");
    const { describeRef } = await loadSource("services/agents/manage.ts");
    const { describeModel } = await loadSource("services/agents/routing-setup.ts");
    const said = (run: () => unknown): string => {
      try {
        return `ok ${JSON.stringify(run())}`;
      } catch (error) {
        return refusal(error);
      }
    };
    const { names, refs } = JSON.parse(inputFile(0)) as { names: (string | null)[]; refs: Ref[] };
    const entries = (preset: Preset): string[] =>
      presets.PRESET_ROLES.flatMap((role: string) =>
        [undefined, "opus"].map((model) => said(() => presets.presetEntry(preset, role, model))),
      );
    return [
      JSON.stringify(presets.PRESET_ROLES),
      ...presets.AGENT_PRESETS.flatMap((preset: Preset) => [
        JSON.stringify(preset),
        JSON.stringify([presets.presetRoles(preset), presets.isTaskOnlyPreset(preset.name)]),
        ...entries(preset),
      ]),
      ...names.flatMap((name) => [
        said(() => presets.requirePreset(name ?? "").name),
        said(() => presets.requirePresetRole(name ?? undefined)),
        String(presets.isTaskOnlyPreset(name ?? "")),
        refusal(presets.taskOnlyPresetError(name ?? "", "--reviewer")),
      ]),
      ...refs.map((ref) => JSON.stringify([describeRef(ref), describeModel(ref)])),
      describeRef(null),
    ].join("\n");
  },
  "detected-programs": async () => {
    const { detectBinary } = await loadSource("services/agents/detect.ts");
    Object.assign(process.env, WITHHELD);
    const lines: string[] = [];
    for (const names of JSON.parse(inputFile(0)) as string[][]) lines.push(JSON.stringify(await detectBinary(names)));
    return plain(lines.join("\n"));
  },
  "routing-edits": async () => {
    const { routingEdit } = await loadSource("services/agents/routing-setup.ts");
    return inputLines(([text, task, review]: [string, Ref, Ref]) => {
      try {
        const { changes, next } = routingEdit(text, { review, task });
        return `ok ${JSON.stringify({ changes, next })}`;
      } catch (error) {
        return withoutReasons(refusal(error));
      }
    });
  },
};
