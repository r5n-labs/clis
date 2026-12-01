import { closeSync, openSync, writeSync } from "node:fs";

const FLUSH_LENGTH = 1_048_576;
const STREAMED_DEPTH = 3;

type Write = (text: string) => void;
type Container = unknown[] | Record<string, unknown>;

function isContainer(value: unknown): value is Container {
  if (typeof value !== "object" || value === null) return false;
  if (typeof (value as { toJSON?: unknown }).toJSON === "function") return false;
  if (Array.isArray(value)) return true;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function encode(value: Container, depth: number, write: Write): void {
  const member = (entry: unknown, prefix: string): boolean => {
    if (depth > 1 && isContainer(entry)) {
      write(prefix);
      encode(entry, depth - 1, write);
      return true;
    }
    const text = JSON.stringify(entry);
    if (text === undefined) return false;
    write(`${prefix}${text}`);
    return true;
  };
  if (Array.isArray(value)) {
    write("[");
    for (let index = 0; index < value.length; index++) {
      const prefix = index ? "," : "";
      if (!member(value[index], prefix)) write(`${prefix}null`);
    }
    write("]");
    return;
  }
  let separator = "";
  write("{");
  for (const key of Object.keys(value)) if (member(value[key], `${separator}${JSON.stringify(key)}:`)) separator = ",";
  write("}");
}

export function writeCompactJson(path: string, value: unknown, mode: number): void {
  const descriptor = openSync(path, "wx", mode);
  let pending = "";
  const flush = () => {
    let buffer = Buffer.from(pending);
    while (buffer.length) buffer = buffer.subarray(writeSync(descriptor, buffer));
    pending = "";
  };
  const write = (text: string) => {
    pending += text;
    if (pending.length >= FLUSH_LENGTH) flush();
  };
  try {
    if (isContainer(value)) encode(value, STREAMED_DEPTH, write);
    else write(String(JSON.stringify(value)));
    write("\n");
    flush();
  } finally {
    closeSync(descriptor);
  }
}
