const HIDDEN_CHARACTERS = /(?![\t\n])[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu;
const HEX_RADIX = 16;
const ESCAPE_DIGITS = 4;

export function escapeHidden(text: string): string {
  return text.replace(HIDDEN_CHARACTERS, escapeCharacter);
}

function escapeCharacter(character: string): string {
  return character
    .split("")
    .map((unit) => `\\u${unit.charCodeAt(0).toString(HEX_RADIX).padStart(ESCAPE_DIGITS, "0")}`)
    .join("");
}
