const QUESTION = /^◆ {2}(.*)$/;
const ANSWERED = /^◇ {2}(.*)$/;
const CANCELLED = /^■ {2}(.*)$/;
const REJECTED = /^▲ {2}(.*)$/;
const TITLE = /^┌ {2}(.*)$/;
const NOTE_TITLE = /^◇ {2}(.*?) ─+╮$/;
const NOTE_LINE = /^│ {2}(.*?) *│$/;
const NOTE_END = /^├─+╯$/;
const FRAME_END = /^└(?: {2}(.*))?$/;
const FRAMED = /^│ {2}(.*)$/;
const LOGGED = /^[●▲■] {2}(.*)$/;
const KEYS = /^[●│] {2}.* · Esc cancel$/;
const SIDE_BY_SIDE = " / ";
const CHOICE = /^([●○◼◻]) (.*)$/;
const EMPTY = /^│?\s*$/;
const NOTHING_TICKED = "Please select at least one option.";
const CURSOR = /[█_]$/;
const REDRAWN = /(?<=[^\n])(?=[◆◇■▲] {2})/g;

const MARKS: Record<string, string> = { "●": "› ", "○": "", "◼": "[x] ", "◻": "[ ] " };

const spaced = (text: string) => text.replaceAll(/ {2,}/g, " ").trimEnd();

function framed(line: string): string {
  const inside = line.replace(FRAMED, "$1");
  if (/^[●○] .* \/ [●○] /.test(inside)) return inside.split(SIDE_BY_SIDE).map(framed).join("\n");
  const choice = CHOICE.exec(inside);
  if (choice) return `${MARKS[choice[1] ?? ""] ?? ""}${spaced(choice[2] ?? "")}`;
  return `› ${spaced(inside.replace(CURSOR, ""))}`.trimEnd();
}

export function transcript(screen: string): string {
  const rows = screen.replaceAll("\r", "").replaceAll(REDRAWN, "\n").split("\n");
  const lines: string[] = [];
  let open: string | undefined;
  let drawing = false;
  let answer: string[] | undefined;
  let rejected = false;
  let cancelled = false;

  const settle = () => {
    if (answer) lines.push(`= ${answer.join(" / ") || "none"}`);
    answer = undefined;
  };

  for (const row of rows) {
    if (answer) {
      const said = FRAMED.exec(row);
      if (said) {
        answer.push(spaced(said[1] ?? ""));
        continue;
      }
      settle();
    }
    if (open !== undefined) {
      const over = [ANSWERED, CANCELLED].find((pattern) => pattern.exec(row)?.[1] === open);
      if (over) {
        if (over === ANSWERED) answer = [];
        else {
          lines.push("= cancelled");
          cancelled = true;
        }
        open = undefined;
        drawing = false;
        continue;
      }
      if (REJECTED.exec(row)?.[1] === open) {
        rejected = true;
        continue;
      }
      const end = FRAME_END.exec(row);
      if (rejected && end) {
        if (end[1] !== NOTHING_TICKED) lines.push(`! ${end[1]}`);
        rejected = false;
      }
      if (end) drawing = false;
      else if (drawing && !KEYS.test(row)) lines.push(framed(row));
      continue;
    }
    if (cancelled && FRAMED.test(row)) continue;
    cancelled = false;
    const question = QUESTION.exec(row);
    if (question) {
      open = question[1] ?? "";
      drawing = true;
      lines.push(`? ${open}`);
      continue;
    }
    if (EMPTY.test(row) || KEYS.test(row) || NOTE_END.test(row)) continue;
    const plain = [NOTE_TITLE, NOTE_LINE, TITLE, FRAME_END, LOGGED].find((pattern) => pattern.test(row));
    const text = spaced(plain ? row.replace(plain, "$1") : row).trim();
    if (text) lines.push(plain === NOTE_TITLE ? `${text}:` : text);
  }
  settle();
  return lines.join("\n");
}
