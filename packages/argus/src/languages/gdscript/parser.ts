import { lazyParser } from "../../syntax/TreeSitterParser";

declare const ARGUS_GDSCRIPT_WASM: string | undefined;

export const gdscriptParser = lazyParser({
  label: "GDScript",
  specifier: "tree-sitter-wasm/gdscript/tree-sitter-gdscript.wasm",
  embedded: typeof ARGUS_GDSCRIPT_WASM === "string" ? ARGUS_GDSCRIPT_WASM : undefined,
});
