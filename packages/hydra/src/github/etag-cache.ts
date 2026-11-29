export type CachedPage<T> = { etag: string; items: readonly T[]; next?: string };

export type EtagCache<T> = { get(url: string): CachedPage<T> | undefined; set(url: string, page: CachedPage<T>): void };

export const DEFAULT_ETAG_ENTRIES = 256;

const ENTITY_TAG = /^(?:W\/)?"[\x21\x23-\x7e]*"$/;

export function isEntityTag(value: string): boolean {
  return ENTITY_TAG.test(value);
}

export function createEtagCache<T>(limit = DEFAULT_ETAG_ENTRIES): EtagCache<T> {
  const pages = new Map<string, CachedPage<T>>();

  const touch = (url: string, page: CachedPage<T>): void => {
    pages.delete(url);
    pages.set(url, page);
  };

  return {
    get(url: string): CachedPage<T> | undefined {
      const page = pages.get(url);
      if (page) touch(url, page);
      return page;
    },

    set(url: string, page: CachedPage<T>): void {
      touch(url, page);
      for (const oldest of pages.keys()) {
        if (pages.size <= limit) return;
        pages.delete(oldest);
      }
    },
  };
}
