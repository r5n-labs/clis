export type ScreenSize = { columns: number; rows: number };

const CONTROL_SEQUENCE = new RegExp(`^${"\x1b"}\\[(\\??)([\\d;]*)([A-Za-z])`);
const TAB_STOP = 8;
const WHOLE_LINE = 2;

export function renderScreen(raw: string, { columns, rows }: ScreenSize): string[] {
  const lines: string[][] = [[]];
  let row = 0;
  let column = 0;

  const top = (): number => Math.max(0, lines.length - rows);
  const line = (index: number): string[] => {
    while (lines.length <= index) lines.push([]);
    return lines[index] ?? [];
  };
  const print = (character: string): void => {
    if (column >= columns) {
      row += 1;
      column = 0;
    }
    const cells = line(row);
    while (cells.length < column) cells.push(" ");
    cells[column] = character;
    column += 1;
  };
  const eraseLine = (mode: number): void => {
    const cells = line(row);
    if (mode === 0) cells.length = Math.min(cells.length, column);
    else if (mode === WHOLE_LINE) cells.length = 0;
    else cells.fill(" ", 0, column + 1);
  };
  const eraseBelow = (): void => {
    eraseLine(0);
    for (const cells of lines.slice(row + 1)) cells.length = 0;
  };
  const control = (command: string, given: string): void => {
    const count = Math.max(1, Number.parseInt(given, 10) || 1);
    const mode = Number.parseInt(given, 10) || 0;
    switch (command) {
      case "A":
        row = Math.max(top(), row - count);
        return;
      case "B":
        row = Math.min(top() + rows - 1, row + count);
        line(row);
        return;
      case "C":
        column = Math.min(columns - 1, column + count);
        return;
      case "D":
        column = Math.max(0, Math.min(column, columns - 1) - count);
        return;
      case "G":
        column = Math.min(columns, count) - 1;
        return;
      case "J":
        if (mode !== 0) throw new Error(`The screen does not know how to erase with mode ${mode}`);
        eraseBelow();
        return;
      case "K":
        eraseLine(mode);
        return;
      case "m":
        return;
      default:
        throw new Error(`The screen does not know the control sequence ${JSON.stringify(given + command)}`);
    }
  };

  for (let rest = raw; rest.length > 0; ) {
    const sequence = CONTROL_SEQUENCE.exec(rest);
    if (sequence !== null) {
      const [whole, isPrivate = "", given = "", command = ""] = sequence;
      if (isPrivate === "") control(command, given);
      rest = rest.slice(whole.length);
      continue;
    }
    const [character = ""] = rest;
    rest = rest.slice(character.length);
    if (character === "\n") line(++row);
    else if (character === "\r") column = 0;
    else if (character === "\b") column = Math.max(0, column - 1);
    else if (character === "\t") column = Math.min(columns - 1, column + TAB_STOP - (column % TAB_STOP));
    else if (character >= " ") print(character);
  }
  const shown = lines.map((cells) => cells.join("").trimEnd());
  return shown.slice(0, shown.findLastIndex((text) => text !== "") + 1);
}
