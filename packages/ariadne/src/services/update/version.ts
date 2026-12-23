export type ReleaseTags = { latest: string | null; next: string | null };

const SEMVER =
  /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;
const PRERELEASE = /^[^+]*-/;
const NEWER = 1;

export function isSemver(version: string): boolean {
  return SEMVER.test(version);
}

export function isPrerelease(version: string): boolean {
  return PRERELEASE.test(version);
}

export function newestRelease(current: string, tags: ReleaseTags): string | null {
  const wantsPrerelease = isSemver(current) && isPrerelease(current);
  const candidates = [tags.latest, ...(wantsPrerelease ? [tags.next] : [])].filter(
    (tag): tag is string => tag !== null && isSemver(tag) && (wantsPrerelease || !isPrerelease(tag)),
  );
  return candidates.reduce<string | null>(
    (best, tag) => (best === null || Bun.semver.order(tag, best) === NEWER ? tag : best),
    null,
  );
}

export function isNewer(candidate: string | null, current: string): boolean {
  if (candidate === null || !isSemver(current)) return false;
  return Bun.semver.order(candidate, current) === NEWER;
}
