import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";

export const VIEWER_BUN_VERSION = "1.4.5";
export const GENERATED_PATH = join(import.meta.dir, "../src/domain/reports/viewer_assets.blood");
const SOURCE_DIRECTORY = join(import.meta.dir, "src");
const BUNDLED_PACKAGES = ["banditypes", "prismjs", "react", "react-dom"];
const REACT_DOM_DEPENDENCY = "scheduler";
const RAW_STRING_CLOSER = /"#*/g;

export type ViewerAssets = { script: string; style: string };
type Generated = ViewerAssets & { inputs: string; assets: string; text: string };

const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

export function packageVersions(): Record<string, string> {
  const own = createRequire(import.meta.url);
  const reactDom = createRequire(own.resolve("react-dom/package.json"));
  return Object.fromEntries([
    ...BUNDLED_PACKAGES.map((name) => [name, own(`${name}/package.json`).version]),
    [REACT_DOM_DEPENDENCY, reactDom(`${REACT_DOM_DEPENDENCY}/package.json`).version],
  ]);
}

export function inputsDigest(): string {
  const files = readdirSync(SOURCE_DIRECTORY, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .sort()
    .map((path) => [path.slice(SOURCE_DIRECTORY.length).replaceAll("\\", "/"), sha256(readFileSync(path, "utf8"))]);
  const build = sha256(readFileSync(join(import.meta.dir, "bundle.ts"), "utf8"));
  return sha256(JSON.stringify({ build, bun: VIEWER_BUN_VERSION, files, packages: packageVersions() }));
}

export const assetsDigest = ({ script, style }: ViewerAssets): string => sha256(JSON.stringify([script, style]));

function rawString(text: string): string {
  if (text.includes("\r")) throw new Error("A Blood raw string cannot hold a carriage return");
  const longest = Math.max(0, ...(text.match(RAW_STRING_CLOSER) ?? []).map((match) => match.length));
  const hashes = "#".repeat(Math.max(1, longest));
  return `r${hashes}"${text}"${hashes}`;
}

export function bloodSource(assets: ViewerAssets): string {
  return `namespace argus

/// The script and the style of the HTML viewer, made from \`argus/viewer/src\` by
/// \`argus/viewer/bundle.ts\` with Bun ${VIEWER_BUN_VERSION}. Do not edit: a test compares both digests.
///
/// Inputs: ${inputsDigest()}
/// Assets: ${assetsDigest(assets)}
priv const VIEWER_SCRIPT: str = ${rawString(assets.script)}

priv const VIEWER_STYLE: str = ${rawString(assets.style)}
`;
}

export function readGenerated(): Generated {
  const text = readFileSync(GENERATED_PATH, "utf8");
  const find = (pattern: RegExp, name: string) => {
    const found = pattern.exec(text)?.at(-1);
    if (found === undefined) throw new Error(`${GENERATED_PATH} has no ${name}`);
    return found;
  };
  return {
    text,
    inputs: find(/^\/\/\/ Inputs: (\w+)$/m, "digest of its inputs"),
    assets: find(/^\/\/\/ Assets: (\w+)$/m, "digest of its assets"),
    script: find(/^priv const VIEWER_SCRIPT: str = r(#+)"([\s\S]*?)"\1$/m, "script"),
    style: find(/^priv const VIEWER_STYLE: str = r(#+)"([\s\S]*?)"\1$/m, "style"),
  };
}
