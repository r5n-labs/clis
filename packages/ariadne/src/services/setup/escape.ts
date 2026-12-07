const HIDDEN_CHARACTERS = /[\p{C}\p{Z}]/gu;
const ORDINARY_SPACE = " ";
const HEX_RADIX = 16;
const BASIC_DIGITS = 4;
const LAST_BASIC_CODE_POINT = 0xffff;

export function escapedText(text: string): string {
  return text.replace(HIDDEN_CHARACTERS, (character) =>
    character === ORDINARY_SPACE ? character : escapeCharacter(character),
  );
}

function escapeCharacter(character: string): string {
  const code = character.codePointAt(0) ?? 0;
  const digits = code.toString(HEX_RADIX);
  return code > LAST_BASIC_CODE_POINT ? `\\u{${digits}}` : `\\u${digits.padStart(BASIC_DIGITS, "0")}`;
}
