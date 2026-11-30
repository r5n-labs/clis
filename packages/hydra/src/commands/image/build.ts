import { args, color, Exit, log, positionals, validateKnownArgs } from "@r5n/cli-core";
import { BaseCommand, type Ctx } from "../../base-command";
import { DEFAULT_GUEST_DNS } from "../../drivers/apple-container/driver";
import { probeHost } from "../../drivers/host";
import { defaultTartStore } from "../../drivers/tart/driver";
import { homeOf } from "../../home";
import {
  buildArgv,
  buildLinuxImage,
  buildTartGolden,
  IMAGE_ARCHES,
  IMAGE_BUILDERS,
  type ImageArch,
  ImageBuildError,
  type ImageBuilder,
  imageRecordPath,
  isImageArch,
  isPinnedBase,
  LINUX_IMAGE_PINS,
  type LinuxImageOptions,
  linuxImageTag,
  provisionArgs,
  provisionScript,
  renderContainerfile,
} from "../../images";

const buildArgs = args({
  arch: { description: "Build for this architecture", displayDefault: "this host's", type: "string" },
  base: { description: "Clone a Tart golden from this registry image, pinned by its sha256 digest", type: "string" },
  builder: {
    description: "Build with this tool",
    displayDefault: "container on macOS, podman on Linux",
    type: "string",
  },
  docker: { default: false, description: "Add Docker Engine and buildx for jobs that need Docker", type: "boolean" },
  dryRun: {
    alias: "n",
    default: false,
    description: "Print the Containerfile and the build command, build nothing",
    type: "boolean",
  },
  secretBearing: {
    default: false,
    description:
      "Build a Tart golden for secret-bearing pools, with RAM disks for the runner's home and temporary files",
    type: "boolean",
  },
});

const buildPositionals = positionals({ kind: { description: "Image to build: linux, macos or tart-linux" } });

type BuildCtx = Ctx<typeof buildArgs, typeof buildPositionals>;

const IMAGE_KINDS = ["linux", "macos", "tart-linux"];
const HOST_ARCH: Partial<Record<NodeJS.Architecture, ImageArch>> = { arm64: "arm64", x64: "amd64" };

export class ImageBuildCommand extends BaseCommand {
  name = "build";
  description = "Build the pinned Linux runner image, or a Tart golden VM, and record it";
  args = buildArgs;
  positionals = buildPositionals;

  async execute(ctx: BuildCtx) {
    validateKnownArgs(ctx.args, buildArgs, "Run 'hydra image build --help' for supported options");
    const kind = ctx.positionals.kind;
    if (kind === undefined || !IMAGE_KINDS.includes(kind)) {
      throw new Exit(`Unknown image "${kind ?? ""}"`, `Choose one of: ${IMAGE_KINDS.join(", ")}`);
    }
    if (kind !== "linux") {
      await buildGolden(ctx, kind === "macos" ? "macos" : "linux");
      return;
    }
    const options: LinuxImageOptions = { arch: imageArch(ctx.args.arch), docker: ctx.args.docker };
    const builder = imageBuilder(ctx.args.builder);

    if (ctx.args.dryRun) {
      process.stdout.write(renderContainerfile(options));
      log.info(
        [
          buildArgv(builder, options, "<context>").join(" "),
          color.dim("The context holds this Containerfile and the guest files; nothing was built."),
        ].join("\n"),
      );
      return;
    }

    log.info(`Building ${linuxImageTag(options)} with runner ${LINUX_IMAGE_PINS.runner.version}`);
    const record = await buildLinuxImage({ ...options, builder, home: homeOf(ctx.config) }).catch((error: unknown) => {
      if (error instanceof ImageBuildError) throw new Exit(error.message, "Fix the build error above and run it again");
      throw error;
    });
    log.success(
      [
        `${color.bold(record.reference)}`,
        color.dim(`Recorded in ${imageRecordPath(homeOf(ctx.config), record.digest)}`),
      ].join("\n"),
    );
  }
}

async function buildGolden(ctx: BuildCtx, guestOs: "linux" | "macos"): Promise<void> {
  const base = ctx.args.base;
  if (!base || !isPinnedBase(base)) {
    throw new Exit(
      "A Tart golden needs --base <registry image@sha256:digest>",
      "Pin the base image by its digest, for example ghcr.io/acme/macos-base:26@sha256:<64 hex digits>",
    );
  }
  const plan = {
    dns: ctx.config.get("fleet")?.dns ?? DEFAULT_GUEST_DNS,
    guestOs,
    secretBearing: ctx.args.secretBearing,
  };
  if (ctx.args.dryRun) {
    process.stdout.write(provisionScript(plan));
    log.info(
      [
        `tart clone ${base} <golden>`,
        `tart ${provisionArgs("<golden>").join(" ")} < the script above`,
        color.dim("Nothing was cloned or recorded."),
      ].join("\n"),
    );
    return;
  }
  const home = homeOf(ctx.config);
  const facts = await probeHost();
  log.info(`Building a ${ctx.args.secretBearing ? "secret-bearing " : ""}${guestOs} golden from ${base}`);
  const record = await buildTartGolden({
    ...plan,
    base,
    home,
    hostVersion: facts.version,
    store: defaultTartStore(),
  }).catch((error: unknown) => {
    if (error instanceof ImageBuildError) throw new Exit(error.message, "Fix the build error above and run it again");
    throw error;
  });
  log.success(
    [
      `${color.bold(record.name)} is a candidate`,
      `disk sha256 ${record.sha256.disk}`,
      color.dim(
        record.variant === "secret"
          ? `Promote it after review with hydra image promote ${record.name} --approve ${record.sha256.disk}`
          : `Promote it with hydra image promote ${record.name}`,
      ),
    ].join("\n"),
  );
}

function imageArch(value: string | undefined): ImageArch {
  const arch = value ?? HOST_ARCH[process.arch];
  if (arch !== undefined && isImageArch(arch)) return arch;
  throw new Exit(`Unknown architecture "${value ?? process.arch}"`, `Choose one of: ${IMAGE_ARCHES.join(", ")}`);
}

function imageBuilder(value: string | undefined): ImageBuilder {
  const builder = value ?? (process.platform === "linux" ? "podman" : "container");
  if (isImageBuilder(builder)) return builder;
  throw new Exit(`Unknown image builder "${builder}"`, `Choose one of: ${IMAGE_BUILDERS.join(", ")}`);
}

function isImageBuilder(value: string): value is ImageBuilder {
  return (IMAGE_BUILDERS as readonly string[]).includes(value);
}
