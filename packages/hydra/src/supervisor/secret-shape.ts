const SECRET_PATTERNS: readonly RegExp[] = [
  /\bgh[opsur]_[A-Za-z0-9]{20,}/,
  /\bgithub_pat_\w{20,}/,
  /\bey[IJ][\w+/=-]{16,}/,
  /-----BEGIN [A-Z ]+-----/,
  /\b(?:Bearer|RemoteAuth)\s+\S{16,}/,
  /:\/\/[^\s/:@]+:[^\s/@]+@/,
  /discord(?:app)?\.com\/api\/webhooks\//i,
];
const OPAQUE_RUN = /[A-Za-z0-9+=_]{24,}/g;
const LETTER = /[A-Za-z]/;
const DIGIT = /\d/;
const PLAIN_KEY = /^[A-Za-z][A-Za-z0-9]{0,31}$/;

export function looksLikeSecret(text: string): boolean {
  if (SECRET_PATTERNS.some((pattern) => pattern.test(text))) return true;
  return [...text.matchAll(OPAQUE_RUN)].some(([run]) => LETTER.test(run) && DIGIT.test(run));
}

export function fieldPath(path: string, key: string): string {
  if (!PLAIN_KEY.test(key) || looksLikeSecret(key)) return path;
  return path ? `${path}.${key}` : key;
}

export function secretShapedPath(value: unknown, path: string): string | undefined {
  if (typeof value === "string") return looksLikeSecret(value) ? path : undefined;
  if (typeof value !== "object" || value === null) return undefined;
  for (const [key, inner] of Object.entries(value)) {
    if (looksLikeSecret(key)) return path;
    const found = secretShapedPath(inner, fieldPath(path, key));
    if (found !== undefined) return found;
  }
  return undefined;
}
