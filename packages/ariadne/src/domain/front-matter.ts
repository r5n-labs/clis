import { ValidationError } from "./validate";
import { keyProblem } from "./yaml-keys";

export type FrontMatter = { data: unknown; body: string };

const DELIMITER = "---";
const BYTE_ORDER_MARK = /^\uFEFF+/;
const CARRIAGE_RETURNS = /\r\n?/g;

export function normaliseLineEndings(text: string): string {
  return text.replace(BYTE_ORDER_MARK, "").replace(CARRIAGE_RETURNS, "\n");
}

export function splitFrontMatter(text: string): FrontMatter {
  const lines = normaliseLineEndings(text).split("\n");
  if (lines[0]?.trimEnd() !== DELIMITER) {
    throw new ValidationError(`the file must start with a "${DELIMITER}" line that opens the front matter`);
  }
  const end = lines.findIndex((line, index) => index > 0 && line.trimEnd() === DELIMITER);
  if (end === -1) throw new ValidationError(`the front matter has no closing "${DELIMITER}" line`);
  return { body: lines.slice(end + 1).join("\n"), data: parseYaml(lines.slice(1, end).join("\n"), "the front matter") };
}

export function joinFrontMatter(fields: readonly string[], body: string): string {
  return `${DELIMITER}\n${fields.join("\n")}\n${DELIMITER}\n${body}`;
}

export function yamlString(value: string): string {
  return JSON.stringify(value.toWellFormed());
}

export function yamlList(values: readonly string[]): string {
  return `[${values.map(yamlString).join(", ")}]`;
}

export function parseYaml(text: string, label: string): unknown {
  const yaml = normaliseLineEndings(text);
  const data = readYaml(yaml, label);
  const problem = keyProblem(yaml);
  if (problem === null) return data;
  throw new ValidationError(`${label} ${problem}`);
}

function readYaml(yaml: string, label: string): unknown {
  try {
    return Bun.YAML.parse(yaml);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new ValidationError(`${label} is not valid YAML (${reason})`);
  }
}
