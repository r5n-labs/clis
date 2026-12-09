const SAFE_ARGUMENT = /^[\w./:=-]+$/;

export function shellArgument(value: string): string {
  return SAFE_ARGUMENT.test(value) ? value : `'${value.replaceAll("'", "'\\''")}'`;
}

export function shellCommand(parts: readonly string[]): string {
  return parts.map(shellArgument).join(" ");
}
