import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { assetsDigest, inputsDigest, packageVersions, readGenerated, VIEWER_BUN_VERSION } from "../viewer-source";

const CI_WORKFLOW = join(import.meta.dir, "../../../.github/workflows/ci.yml");
const NOTICES = join(import.meta.dir, "../../THIRD_PARTY_NOTICES.md");
const NOTICE_NAMES: Record<string, string> = { prismjs: "Prism", react: "React", "react-dom": "React DOM" };
const STALE = `argus/src/domain/reports/viewer_assets.blood is stale: run argus/viewer/bundle.ts with Bun ${VIEWER_BUN_VERSION}`;

test("the viewer in the Blood sources was bundled from these sources and package versions", () => {
  expect(readGenerated().inputs, STALE).toBe(inputsDigest());
});

test("the viewer in the Blood sources is what the bundler wrote", () => {
  const generated = readGenerated();
  expect(assetsDigest(generated), STALE).toBe(generated.assets);
  expect(generated.style).toBe(readFileSync(join(import.meta.dir, "../src/styles.css"), "utf8"));
});

test("the notices name every bundled package at its version", () => {
  const headings =
    readFileSync(NOTICES, "utf8")
      .match(/^## .* in the HTML viewer$/gm)
      ?.join("\n") ?? "";
  for (const [name, version] of Object.entries(packageVersions()))
    expect(headings).toContain(`${NOTICE_NAMES[name] ?? name} ${version}`);
});

test("CI has the Bun release that bundles the viewer", () => {
  const version = /^ {2}BUN_VERSION: "?([\d.]+)"?$/m.exec(readFileSync(CI_WORKFLOW, "utf8"))?.[1];
  expect(version).toBe(VIEWER_BUN_VERSION);
});

test.if(Bun.version === VIEWER_BUN_VERSION)("bundling again gives the same bytes", () => {
  const bundled = Bun.spawnSync([process.execPath, join(import.meta.dir, "../bundle.ts"), "--print"]);
  expect(bundled.stderr.toString()).toBe("");
  expect(bundled.stdout.toString() === readGenerated().text, STALE).toBe(true);
});

test.if(Bun.version !== VIEWER_BUN_VERSION)("another Bun release does not bundle the viewer", () => {
  const refused = Bun.spawnSync([process.execPath, join(import.meta.dir, "../bundle.ts"), "--print"]);
  expect(refused.exitCode).toBe(1);
  expect(refused.stdout.toString()).toBe("");
  expect(refused.stderr.toString()).toContain(`bundled with Bun ${VIEWER_BUN_VERSION}`);
});
