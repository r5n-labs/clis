const CONTROL_CHARACTERS = /[\p{Cc}\p{Cf}]/u;

export function guardId(value: number, what: string): void {
  if (Number.isSafeInteger(value) && value > 0) return;
  throw new RangeError(`${what} must be a positive integer, got ${String(value)}`);
}

export function guardIndex(value: number, what: string): void {
  if (Number.isSafeInteger(value) && value >= 0) return;
  throw new RangeError(`${what} must be a whole number, got ${String(value)}`);
}

export function guardName(value: string, what: string): void {
  if (typeof value === "string" && value.trim() !== "" && !CONTROL_CHARACTERS.test(value)) return;
  throw new RangeError(`${what} must be a non-empty name without control characters`);
}
