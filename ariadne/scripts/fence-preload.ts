const FENCE = Symbol.for("ariadne.fence");
const CHANGES = [
  "appendFile",
  "chmod",
  "chown",
  "copyFile",
  "cp",
  "lchown",
  "link",
  "lutimes",
  "mkdir",
  "mkdtemp",
  "open",
  "rename",
  "rm",
  "rmdir",
  "symlink",
  "truncate",
  "unlink",
  "utimes",
  "writeFile",
] as const;

export type ChangeName = (typeof CHANGES)[number];
type Change = (...args: unknown[]) => unknown;
type Fence = { check: ((name: ChangeName, args: readonly unknown[]) => void) | null };

function replace(fence: Fence, from: object, key: string, name: ChangeName): void {
  const change: unknown = Reflect.get(from, key);
  if (typeof change !== "function") return;
  const value: Change = (...args) => {
    fence.check?.(name, args);
    return Reflect.apply(change, from, args);
  };
  Object.defineProperty(from, key, { configurable: true, enumerable: true, value, writable: true });
}

function placeFence(): Fence {
  const fence: Fence = { check: null };
  const fs = process.getBuiltinModule("node:fs");
  for (const name of CHANGES) {
    replace(fence, fs, `${name}Sync`, name);
    replace(fence, fs, name, name);
    replace(fence, fs.promises, name, name);
  }
  replace(fence, fs, "createWriteStream", "writeFile");
  process.getBuiltinModule("node:module").syncBuiltinESMExports();
  Reflect.set(globalThis, FENCE, fence);
  return fence;
}

export const fence: Fence = (Reflect.get(globalThis, FENCE) as Fence | undefined) ?? placeFence();
