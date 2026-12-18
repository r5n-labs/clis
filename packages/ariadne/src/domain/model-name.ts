import { readNonEmptyString, ValidationError } from "./validate";

export const MAX_MODEL_NAME_LENGTH = 200;
export const MODEL_NAME_RULE = `it starts with a letter or digit, holds only letters, digits and . _ - : / @ + = [ ] # and has at most ${MAX_MODEL_NAME_LENGTH} characters`;
export const MODEL_NAME_HINT = "Use a model name such as opus, gpt-5.5 or anthropic/claude-sonnet-4";

const MODEL_NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:/@+=[\]#-]*$/;

export function isModelName(text: string): boolean {
  return text.length <= MAX_MODEL_NAME_LENGTH && MODEL_NAME_PATTERN.test(text);
}

export function modelNameProblem(subject: string): string {
  return `${subject} must be a model name: ${MODEL_NAME_RULE}`;
}

export function readModelName(value: unknown, path: string): string {
  const name = readNonEmptyString(value, path);
  if (isModelName(name)) return name;
  throw new ValidationError(modelNameProblem(path));
}
