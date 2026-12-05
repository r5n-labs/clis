import { expect, test } from "bun:test";

const COLOUR_MODULE = `${import.meta.dir}/../../src/util/color.ts`;
const RAW_INDEX_BYTE_CODE = "\x1b[38;5;\x09m";

test("falls back to the basic colour code when Bun encodes the index as a raw byte", () => {
  const script = `Bun.color = () => ${JSON.stringify(RAW_INDEX_BYTE_CODE)};
const { color } = await import(${JSON.stringify(COLOUR_MODULE)});
process.stdout.write(color.red("x"));`;
  const { NO_COLOR: _noColor, ...inherited } = process.env;

  const result = Bun.spawnSync([process.execPath, "-e", script], { env: { ...inherited, FORCE_COLOR: "1" } });

  expect(result.stdout.toString()).toBe("\x1b[31mx\x1b[0m");
});
