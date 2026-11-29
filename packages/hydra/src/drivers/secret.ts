const REDACTED = "[redacted]";
const INSPECT = Symbol.for("nodejs.util.inspect.custom");
const LINE_BREAK = /[\r\n]/;

export type StdinSecret = { contains(text: string): boolean; line(): string; toJSON(): string; toString(): string };

export function stdinSecret(value: string): StdinSecret {
  if (value.length === 0 || LINE_BREAK.test(value)) throw new Error("A stdin secret must be one non-empty line");

  const secret: StdinSecret = {
    contains: (text) => text.includes(value),
    line: () => `${value}\n`,
    toJSON: () => REDACTED,
    toString: () => REDACTED,
  };
  return Object.defineProperty(secret, INSPECT, { value: () => REDACTED });
}
