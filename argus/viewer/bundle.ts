import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { bloodSource, GENERATED_PATH, VIEWER_BUN_VERSION, type ViewerAssets } from "./viewer-source";

const PRINT_FLAG = "--print";
const FAILURE_EXIT_CODE = 1;

async function bundleViewer(): Promise<ViewerAssets> {
  const result = await Bun.build({
    entrypoints: [join(import.meta.dir, "src/main.tsx")],
    target: "browser",
    format: "iife",
    minify: true,
    packages: "bundle",
    define: { "process.env.NODE_ENV": JSON.stringify("production") },
  });
  if (!result.success) throw new Error(`Cannot build the report viewer: ${result.logs.join("\n")}`);
  const output = result.outputs.find((item) => item.kind === "entry-point");
  if (!output) throw new Error("The build of the report viewer gave no JavaScript");
  return { script: await output.text(), style: readFileSync(join(import.meta.dir, "src/styles.css"), "utf8") };
}

async function main(args: readonly string[]): Promise<number> {
  if (Bun.version !== VIEWER_BUN_VERSION) {
    console.error(`The viewer is bundled with Bun ${VIEWER_BUN_VERSION}, and this is ${Bun.version}`);
    console.error("Run this file with that release, for example <path of bun>/bun argus/viewer/bundle.ts");
    return FAILURE_EXIT_CODE;
  }
  const text = bloodSource(await bundleViewer());
  if (args.includes(PRINT_FLAG)) process.stdout.write(text);
  else writeFileSync(GENERATED_PATH, text);
  return 0;
}

process.exitCode = await main(process.argv.slice(2));
