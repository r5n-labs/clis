import type { Writable } from "node:stream";
import { styleText } from "node:util";
import { type CANCEL_SYMBOL, ConfirmPrompt, type State, TextPrompt, wrapTextWithPrefix } from "@clack/core";
import {
  type ConfirmOptions,
  S_BAR,
  S_BAR_END,
  S_RADIO_ACTIVE,
  S_RADIO_INACTIVE,
  symbol,
  type TextOptions,
} from "@clack/prompts";

type Answer<T> = Promise<T | typeof CANCEL_SYMBOL>;
type Framed<TOptions> = Omit<TOptions, "accessible" | "withGuide"> & { keys: string };
type Question = { keys: string; message: string; output?: Writable };
type Drawing = { error: string; state: State };

export type FramedConfirmOptions = Framed<Omit<ConfirmOptions, "vertical">>;
export type FramedTextOptions = Framed<TextOptions>;

const GAP = "  ";
const ERROR_INDENT = " ".repeat(S_BAR_END.length + GAP.length);
const EMPTY_INPUT = "_";

export function confirm({
  active = "Yes",
  inactive = "No",
  initialValue = true,
  input,
  signal,
  ...question
}: FramedConfirmOptions): Answer<boolean> {
  return new ConfirmPrompt({
    active,
    inactive,
    initialValue,
    input,
    output: question.output,
    render() {
      const isYes = this.value === true;
      const choices = [choice(active, isYes), choice(inactive, !isYes)];
      return isOver(this.state)
        ? record(this.state, question, isYes ? active : inactive)
        : frame(this, question, choices.join(` ${styleText("dim", "/")} `));
    },
    signal,
  }).prompt() as Answer<boolean>;
}

export function text({
  defaultValue,
  initialValue,
  input,
  placeholder,
  signal,
  validate,
  ...question
}: FramedTextOptions): Answer<string> {
  return new TextPrompt({
    defaultValue,
    initialValue,
    input,
    output: question.output,
    placeholder,
    render() {
      return isOver(this.state)
        ? record(this.state, question, this.value ?? "")
        : frame(this, question, this.userInput ? this.userInputWithCursor : emptyInput(placeholder));
    },
    signal,
    validate,
  }).prompt() as Answer<string>;
}

function isOver(state: State): boolean {
  return state === "submit" || state === "cancel";
}

function frame({ error, state }: Drawing, { keys, message, output }: Question, answer: string): string {
  const paint = state === "error" ? "yellow" : "cyan";
  const edge = `${styleText(paint, S_BAR)}${GAP}`;
  const corner = styleText(paint, S_BAR_END);
  return [
    ...asked(state, message, output),
    wrapTextWithPrefix(output, answer, edge),
    wrapTextWithPrefix(output, keys, edge),
    state === "error" ? wrapTextWithPrefix(output, styleText(paint, error), ERROR_INDENT, `${corner}${GAP}`) : corner,
    "",
  ].join("\n");
}

function record(state: State, { message, output }: Question, answer: string): string {
  const bar = styleText("gray", S_BAR);
  const isCancelled = state === "cancel";
  const said = styleText(isCancelled ? ["strikethrough", "dim"] : "dim", answer);
  const rows =
    answer === "" ? [bar] : [wrapTextWithPrefix(output, said, `${bar}${GAP}`), ...(isCancelled ? [bar] : [])];
  return [...asked(state, message, output), ...rows].join("\n");
}

function asked(state: State, message: string, output: Writable | undefined): string[] {
  const bar = styleText("gray", S_BAR);
  return [bar, wrapTextWithPrefix(output, message, `${bar}${GAP}`, `${symbol(state)}${GAP}`)];
}

function choice(label: string, isChosen: boolean): string {
  return isChosen
    ? `${styleText("green", S_RADIO_ACTIVE)} ${label}`
    : `${styleText("dim", S_RADIO_INACTIVE)} ${styleText("dim", label)}`;
}

function emptyInput(placeholder = ""): string {
  return placeholder === ""
    ? styleText(["inverse", "hidden"], EMPTY_INPUT)
    : styleText("inverse", placeholder.slice(0, 1)) + styleText("dim", placeholder.slice(1));
}
