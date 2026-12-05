import { plugin } from "bun";
import { beyondHost } from "./toolchain-host";

type Walk = typeof import("../../src/toolchain/walk");
type Launchd = typeof import("../../src/service/launchd");

export type ToolchainPaths = {
  openAbove: string[];
  service: Parameters<Launchd["installedServiceFindings"]>[0];
  walk: Parameters<Walk["walkToolchain"]>[0];
};

const { HYDRA_TEST_TOOLCHAIN } = process.env;
if (!HYDRA_TEST_TOOLCHAIN) throw new Error("toolchain-preload.ts needs HYDRA_TEST_TOOLCHAIN");
const paths = JSON.parse(HYDRA_TEST_TOOLCHAIN) as ToolchainPaths;

plugin({
  name: "toolchain-paths",
  setup(build) {
    build.onLoad({ filter: /\/src\/toolchain\/walk\.ts$/ }, async ({ path }) => {
      const real = (await import(`${path}?real`)) as Walk;
      const walkToolchain: Walk["walkToolchain"] = async (options) => {
        const report = await real.walkToolchain({ ...paths.walk, ...options });
        return { ...report, findings: beyondHost(report.findings, paths.openAbove) };
      };
      return { exports: { ...real, walkToolchain }, loader: "object" };
    });
    build.onLoad({ filter: /\/src\/service\/launchd\.ts$/ }, async ({ path }) => {
      const real = (await import(`${path}?real`)) as Launchd;
      const installedServiceFindings: Launchd["installedServiceFindings"] = (options) =>
        real.installedServiceFindings({ ...paths.service, ...options });
      return { exports: { ...real, installedServiceFindings }, loader: "object" };
    });
  },
});
