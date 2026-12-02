const REMOVED = "-";
const ADDED = "+";
const LINE_BREAK = "\n";

export function diffLines(before: string, after: string): string[] {
  const left = linesOf(before);
  const right = linesOf(after);
  const common = commonLengths(left, right);
  const changes: string[] = [];
  let leftIndex = 0;
  let rightIndex = 0;
  while (leftIndex < left.length && rightIndex < right.length) {
    if (left[leftIndex] === right[rightIndex]) {
      leftIndex++;
      rightIndex++;
    } else if (lengthAt(common, leftIndex + 1, rightIndex) >= lengthAt(common, leftIndex, rightIndex + 1)) {
      changes.push(`${REMOVED}${left[leftIndex]}`);
      leftIndex++;
    } else {
      changes.push(`${ADDED}${right[rightIndex]}`);
      rightIndex++;
    }
  }
  for (const line of left.slice(leftIndex)) changes.push(`${REMOVED}${line}`);
  for (const line of right.slice(rightIndex)) changes.push(`${ADDED}${line}`);
  return changes;
}

function linesOf(text: string): string[] {
  if (text.length === 0) return [];
  const lines = text.split(LINE_BREAK);
  if (lines.at(-1) === "") lines.pop();
  return lines;
}

function commonLengths(left: readonly string[], right: readonly string[]): number[][] {
  const table = Array.from({ length: left.length + 1 }, () => new Array<number>(right.length + 1).fill(0));
  for (let row = left.length - 1; row >= 0; row--) {
    const current = table[row] ?? [];
    for (let column = right.length - 1; column >= 0; column--) {
      current[column] =
        left[row] === right[column]
          ? lengthAt(table, row + 1, column + 1) + 1
          : Math.max(lengthAt(table, row + 1, column), lengthAt(table, row, column + 1));
    }
  }
  return table;
}

function lengthAt(table: readonly (readonly number[])[], row: number, column: number): number {
  return table[row]?.[column] ?? 0;
}
