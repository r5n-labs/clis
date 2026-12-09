import { confirm, Exit, log, multiselect, select } from "@r5n/cli-core";
import type { ConfigEditor } from "../../config/ConfigEditor";
import { readJson } from "../../config/loader";
import type { ArgusConfig } from "../../config/types";
import { GROUPS } from "../../constants";
import type { TargetGroup } from "../../domain/question";
import { PRESETS } from "../../presets";
import { QUESTION_FILE_HINT, requirePrompt } from "./prompt-values";
import { promptQuestion } from "./question-prompts";
import { parseSettingValue, promptSetting, settingName } from "./settings";

const CHANGE_PRESETS = ["changes", "all"];
const PRESET_HINT = "Name the presets: argus config preset <names...>";
const SETTING_HINT = "Use argus config set <key> <value>";

export class ConfigActions {
  constructor(
    private readonly editor: ConfigEditor,
    private readonly interactive: boolean,
  ) {}

  config(): ArgusConfig {
    return this.editor.config;
  }

  async addPresets(names: readonly string[] = []): Promise<void> {
    const selected = names.length ? [...names] : await this.choosePresets();
    const changed = this.editor.addPresets(selected);
    console.log(changed ? `Saved ${this.editor.path}` : "Selected presets are already configured");
    if (selected.some((name) => CHANGE_PRESETS.includes(name)))
      log.info(
        "Change checks require --base <revision> on run, run --dry-run and report create (for example --base HEAD)",
      );
  }

  async addQuestion(groupName?: string, file?: string): Promise<void> {
    const group = await this.resolveGroup(groupName);
    if (file) {
      this.editor.addQuestion(group, readJson(file), file);
      return this.saved();
    }
    requirePrompt(this.interactive, QUESTION_FILE_HINT);
    this.editor.addQuestion(group, await promptQuestion());
    this.saved();
  }

  async editQuestion(groupName?: string, id?: string, file?: string): Promise<void> {
    const group = await this.resolveGroup(groupName);
    const questionId = await this.resolveQuestion(group, id);
    if (file) {
      this.editor.editQuestion(group, questionId, readJson(file), file);
      return this.saved();
    }
    const existing = this.editor.question(group, questionId);
    requirePrompt(this.interactive, QUESTION_FILE_HINT);
    this.editor.replaceQuestion(group, questionId, await promptQuestion(existing));
    this.saved();
  }

  async removeQuestion(groupName?: string, id?: string): Promise<void> {
    const group = await this.resolveGroup(groupName);
    const questionId = await this.resolveQuestion(group, id);
    if (id === undefined && !(await this.confirmRemoval(group, questionId))) return;
    this.editor.removeQuestion(group, questionId);
    this.saved();
  }

  setValue(name: string, input: string): void {
    const key = settingName(name);
    this.editor.set(key, parseSettingValue(key, input));
    this.saved();
  }

  async promptSetting(): Promise<void> {
    requirePrompt(this.interactive, SETTING_HINT);
    const change = await promptSetting(this.editor.config);
    this.editor.set(change.key, change.value);
    this.saved();
  }

  private async choosePresets(): Promise<string[]> {
    requirePrompt(this.interactive, PRESET_HINT);
    return multiselect({
      message: "Add presets",
      options: Object.entries(PRESETS).map(([value, preset]) => ({
        label: value,
        hint: `${preset.group}: ${preset.question.id}`,
        value,
      })),
    });
  }

  private async confirmRemoval(group: TargetGroup, id: string): Promise<boolean> {
    requirePrompt(this.interactive, "Use argus config question <group> <id> --remove");
    return confirm({ message: `Remove ${group}/${id}? Cached answers will be kept.`, initialValue: false });
  }

  private async resolveGroup(value?: string): Promise<TargetGroup> {
    if (value !== undefined) {
      const group = GROUPS.find((group) => group === value);
      if (!group) throw new Exit(`Unknown question group: ${value}`, `Choose ${GROUPS.join(", ")}`);
      return group;
    }
    requirePrompt(this.interactive, "Name the group: argus config question <group> [id]");
    return select({ message: "Question group", options: GROUPS.map((value) => ({ label: value, value })) });
  }

  private async resolveQuestion(group: TargetGroup, id?: string): Promise<string> {
    if (id !== undefined) return this.editor.question(group, id).id;
    const questions = this.editor.config.questions[group];
    if (!questions.length) throw new Exit(`No questions configured in ${group}`);
    requirePrompt(this.interactive, "Name the question: argus config question <group> <id>");
    return select({
      message: "Question",
      options: questions.map((question) => ({ label: question.id, hint: question.instructions, value: question.id })),
    });
  }

  private saved(): void {
    console.log(`Saved ${this.editor.path}`);
  }
}
