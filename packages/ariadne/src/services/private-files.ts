import { appendFileSync, chmodSync, closeSync, fchmodSync, fstatSync, mkdirSync, openSync, statSync } from "node:fs";

export const PRIVATE_FILE_MODE = 0o600;
export const PRIVATE_DIRECTORY_MODE = 0o700;

const PERMISSION_BITS = 0o777;
const APPEND = "a";

export function restrictDirectory(path: string): void {
  mkdirSync(path, { mode: PRIVATE_DIRECTORY_MODE, recursive: true });
  const permissions = statSync(path).mode & PERMISSION_BITS;
  const restricted = permissions & PRIVATE_DIRECTORY_MODE;
  if (restricted !== permissions) chmodSync(path, restricted);
}

export function appendPrivately(path: string, text: string): void {
  const descriptor = openSync(path, APPEND, PRIVATE_FILE_MODE);
  try {
    const permissions = fstatSync(descriptor).mode & PERMISSION_BITS;
    const restricted = permissions & PRIVATE_FILE_MODE;
    if (restricted !== permissions) fchmodSync(descriptor, restricted);
    appendFileSync(descriptor, text);
  } finally {
    closeSync(descriptor);
  }
}
