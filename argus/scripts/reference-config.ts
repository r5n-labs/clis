import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { eachCase, input, loadSource, outcome, type Query } from "./reference-kit";

type Edit = { run: string; group?: string; id?: string; names?: string[]; value?: unknown; source?: string };

const CONFIG = ".argus/config.json";

function writeConfig(text: string): string {
  mkdirSync(".argus", { recursive: true });
  writeFileSync(CONFIG, text);
  return join(process.cwd(), CONFIG);
}

export const configQueries: Record<string, Query> = {
  "config-parses": async () => {
    const { parseConfig } = await loadSource("config/validation.ts");
    return eachCase(input(0), (text: string) => parseConfig(JSON.parse(text)));
  },
  "config-loads": async () => {
    const { loadConfig } = await loadSource("config/loader.ts");
    return eachCase(input(0), (text: string) => {
      const { path, root, stateDir } = loadConfig(writeConfig(text));
      return { path, root, stateDir };
    });
  },
  "config-edits": async () => {
    const { ConfigEditor } = await loadSource("config/ConfigEditor.ts");
    const editor = new ConfigEditor(writeConfig(input(0)));
    const steps = (input(1) as Edit[]).map(({ run, group, id, names, value, source }) => {
      const said = outcome(() => {
        if (run === "addPresets") return editor.addPresets(names);
        if (run === "addQuestion") return editor.addQuestion(group, value, source) ?? null;
        if (run === "removeQuestion") return editor.removeQuestion(group, id) ?? null;
        if (run === "set") return editor.set(id, value) ?? null;
        if (run === "editQuestion") return editor.editQuestion(group, id, value, source) ?? null;
        return editor.replaceQuestion(group, id, value, source) ?? null;
      });
      return `${run} ${said}\n${readFileSync(CONFIG, "utf8")}`;
    });
    return steps.join("");
  },
  presets: async () => {
    const { defaultConfig, presetQuestions } = await loadSource("presets/index.ts");
    const defaults = ["naming", "all"].map((preset) => JSON.stringify(defaultConfig("proj", preset)));
    return [...defaults, eachCase(input(0), (names: string[]) => presetQuestions(names))].join("\n");
  },
  models: async () => {
    const { resolveModel } = await loadSource("providers/models.ts");
    return eachCase(input(0), (name: string) => resolveModel(name));
  },
};
