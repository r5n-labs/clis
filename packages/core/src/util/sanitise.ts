const ESCAPE = 0x1b;
const SGR_SEQUENCE = new RegExp(`${String.fromCharCode(ESCAPE)}\\[[\\d;]*m`, "g");
const TAB = 0x09;
const LINE_FEED = 0x0a;
const LAST_C0_CONTROL = 0x1f;
const FIRST_DELETE_OR_C1_CONTROL = 0x7f;
const LAST_C1_CONTROL = 0x9f;
const HEX_RADIX = 16;
const ESCAPE_DIGITS = 4;
const MULTILINE: ReadonlySet<number> = new Set([TAB, LINE_FEED]);
const SINGLE_LINE: ReadonlySet<number> = new Set();

export function sanitise(text: string): string {
  return escapeControls(text, MULTILINE);
}

export function sanitiseLine(text: string): string {
  return escapeControls(text, SINGLE_LINE);
}

function escapeControls(text: string, kept: ReadonlySet<number>): string {
  return Array.from(text.replace(SGR_SEQUENCE, ""), (character) => {
    const code = character.charCodeAt(0);
    const control =
      (code <= LAST_C0_CONTROL && !kept.has(code)) || (code >= FIRST_DELETE_OR_C1_CONTROL && code <= LAST_C1_CONTROL);
    return control ? `\\u${code.toString(HEX_RADIX).padStart(ESCAPE_DIGITS, "0")}` : character;
  }).join("");
}
