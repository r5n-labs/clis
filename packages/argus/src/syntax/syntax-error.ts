import { Exit } from "@r5n/cli-core";
import type { Node } from "web-tree-sitter";
import { ONE_BASED_LINE } from "../constants";

export const SYNTAX_ERROR_TAG = "SyntaxNotUnderstood";

export type SourcePosition = Readonly<{ line: number; column?: number }>;

const ONE_BASED_COLUMN = 1;
const FAILURE_EXIT_CODE = 1;
const DEFAULT_HINT = "Fix the invalid syntax, or exclude the file; Argus will not silently omit evidence";

export function nodePosition(node: Node): SourcePosition {
  return { line: node.startPosition.row + ONE_BASED_LINE, column: node.startPosition.column + ONE_BASED_COLUMN };
}

export function textPosition(lineIndex: number, text: string): SourcePosition {
  return { line: lineIndex + ONE_BASED_LINE, column: text.search(/\S|$/) + ONE_BASED_COLUMN };
}

export function syntaxNotUnderstood(
  message: string,
  path: string,
  position: SourcePosition,
  hint = DEFAULT_HINT,
): Exit {
  const location = position.column === undefined ? position.line : `${position.line}:${position.column}`;
  return new Exit(`${message}: ${path}:${location}`, hint, FAILURE_EXIT_CODE, { tag: SYNTAX_ERROR_TAG });
}
