import { closeSync, constants, fstatSync, openSync, readSync } from "node:fs";
import { Exit, errorMessage, FAILURE_EXIT_CODE } from "@r5n/cli-core";

export const NOTE_FILE_TAG = "NoteFileUnreadable";
export const NOTE_TEXT_TAG = "NoteTextInvalid";
export const NOTE_INPUT_MAX_BYTES = 65_536;

const STDIN_SOURCE = "standard input";
const NOT_REGULAR = "it is not a regular file";
const OPEN_FLAGS = constants.O_RDONLY | constants.O_NONBLOCK;
const UTF8 = "utf-8";
const CRLF = "\r\n";
const LINE_FEED = "\n";
const ALLOWED_CONTROLS: ReadonlySet<string> = new Set(["\t", LINE_FEED]);
const CONTROL_CHARACTER = /\p{Cc}/u;
const HEX_RADIX = 16;
const CODE_POINT_DIGITS = 4;
const UNREADABLE_HINT = "Check the path: --file reads a regular text file";
const UTF8_HINT = "Save the text as UTF-8, then run ari note again";
const CONTROL_HINT = "Remove it: a note holds text, tabs and line breaks only";
const EMPTY_HINT = "Write the note into it, or pass the text as arguments";
const TOO_LARGE_HINT = "Shorten the note, or keep the long text in a file of the repository and note where it is";

export function readNoteFile(path: string): string {
  const descriptor = openNoteFile(path);
  try {
    if (!fstatSync(descriptor).isFile()) throw unreadable(path, NOT_REGULAR, null);
    return noteText(fileBytes(path, descriptor), path);
  } finally {
    closeSync(descriptor);
  }
}

export async function readNoteStdin(): Promise<string> {
  const chunks: Uint8Array[] = [];
  let length = 0;
  for await (const chunk of Bun.stdin.stream()) {
    length += chunk.byteLength;
    if (length > NOTE_INPUT_MAX_BYTES) throw tooLarge(STDIN_SOURCE);
    chunks.push(chunk);
  }
  return noteText(Buffer.concat(chunks), STDIN_SOURCE);
}

function openNoteFile(path: string): number {
  try {
    return openSync(path, OPEN_FLAGS);
  } catch (error) {
    throw unreadable(path, errorMessage(error), error);
  }
}

function fileBytes(path: string, descriptor: number): Uint8Array {
  const buffer = new Uint8Array(NOTE_INPUT_MAX_BYTES + 1);
  let length = 0;
  for (;;) {
    const read = readChunk(path, descriptor, buffer, length);
    if (read === 0) return buffer.subarray(0, length);
    length += read;
    if (length > NOTE_INPUT_MAX_BYTES) throw tooLarge(path);
  }
}

function readChunk(path: string, descriptor: number, buffer: Uint8Array, offset: number): number {
  try {
    return readSync(descriptor, buffer, offset, buffer.length - offset, null);
  } catch (error) {
    throw unreadable(path, errorMessage(error), error);
  }
}

function noteText(bytes: Uint8Array, source: string): string {
  const lines = decoded(bytes, source).replaceAll(CRLF, LINE_FEED);
  const text = lines.endsWith(LINE_FEED) ? lines.slice(0, -LINE_FEED.length) : lines;
  const control = controlCharacter(text);
  if (control !== null) {
    throw invalid(`${source} holds the control character ${control}, which a note cannot hold`, CONTROL_HINT);
  }
  if (text.trim().length === 0) throw invalid(`${source} holds no note text`, EMPTY_HINT);
  return text;
}

function decoded(bytes: Uint8Array, source: string): string {
  try {
    return new TextDecoder(UTF8, { fatal: true }).decode(bytes);
  } catch {
    throw invalid(`${source} is not UTF-8 text`, UTF8_HINT);
  }
}

function controlCharacter(text: string): string | null {
  for (const char of text) {
    if (ALLOWED_CONTROLS.has(char) || !CONTROL_CHARACTER.test(char)) continue;
    const code = char.codePointAt(0) ?? 0;
    return `U+${code.toString(HEX_RADIX).toUpperCase().padStart(CODE_POINT_DIGITS, "0")}`;
  }
  return null;
}

function invalid(message: string, hint: string): Exit {
  return new Exit(message, hint, FAILURE_EXIT_CODE, { tag: NOTE_TEXT_TAG });
}

function unreadable(path: string, reason: string, cause: unknown): Exit {
  const options = cause === null ? { tag: NOTE_FILE_TAG } : { cause, tag: NOTE_FILE_TAG };
  return new Exit(`ari note cannot read ${path}: ${reason}`, UNREADABLE_HINT, FAILURE_EXIT_CODE, options);
}

function tooLarge(source: string): Exit {
  return invalid(`${source} holds more than ${NOTE_INPUT_MAX_BYTES} bytes, more than a note takes`, TOO_LARGE_HINT);
}
