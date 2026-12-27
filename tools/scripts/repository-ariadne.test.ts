import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { runProcess } from "./test-support";

type Job = { steps: { env?: Record<string, string>; name?: string; run?: string }[] };

const REPOSITORY_ROOT = join(import.meta.dir, "../..");
const RUNNER_TEMP = "/runner temp";
const SMOKE_STEP = "Ask the release binary of ariadne what it is";
const PROGRAM = (platform: string) =>
  `ariadne/scripts/smoke-test.sh|${RUNNER_TEMP}/ariadne-release/ariadne-${platform}|`;
const EMULATED = PROGRAM("linux-x64").replace("smoke-test.sh|", "smoke-test.sh|qemu-x86_64|-cpu|qemu64|");
const read = (path: string) => readFileSync(join(REPOSITORY_ROOT, path), "utf8");
const { jobs } = Bun.YAML.parse(read(".github/workflows/ci.yml")) as { jobs: Record<string, Job> };

describe("the packages of the Blood ariadne in CI", () => {
  test.each([
    { platform: "darwin-arm64", started: PROGRAM("darwin-arm64") },
    { platform: "linux-arm64", started: PROGRAM("linux-arm64") },
    { platform: "linux-x64", started: EMULATED },
  ])("asks the release binary of $platform, on Linux x64 on a CPU without AVX", async ({ platform, started }) => {
    const step = jobs.blood?.steps.find(({ name }) => name === SMOKE_STEP)?.run ?? "";
    const result = await runProcess(["bash", "-ec", `sh() { printf '%s|' "$@"; }\n${step}`], {
      env: { PATH: "/usr/bin:/bin", PLATFORM: platform, RUNNER_TEMP },
    });
    expect([result.exitCode, result.stdout]).toEqual([0, started]);
  });

  test("starts the entry for old runs under every Bun release that the images pin", () => {
    const step = jobs["linux-launchers"]?.steps.find(({ env }) => env?.BUN_IMAGES !== undefined);
    const perImage = step?.run?.split("for image in $BUN_IMAGES; do")[1];
    expect(perImage).toContain('--entrypoint sh "$image" /repo/ariadne/scripts/entry-test.sh bun');
  });
});
