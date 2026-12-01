import { chmodSync, mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { array, object, string } from "banditypes";
import { guardArgv } from "../drivers/argv";
import { runProcess } from "../drivers/process";
import type { DriverId } from "../drivers/types";
import { CONTAINERFILE, GUEST_CONTEXT_DIR, type LinuxImageOptions, renderContainerfile } from "./containerfile";
import { guestFiles, guestLayout } from "./guest";
import { LINUX_IMAGE_PINS } from "./pins";

export const IMAGE_BUILDERS = ["container", "podman"] as const;

export type ImageBuilder = (typeof IMAGE_BUILDERS)[number];

export type ToolResult = { exitCode: number; stderr: string; stdout: string };

export type ToolOptions = { stream: boolean; timeoutMs: number };

export type LinuxImageBuild = LinuxImageOptions & { builder: ImageBuilder; home: string };

export type ImageRecord = {
  arch: LinuxImageOptions["arch"];
  builder: ImageBuilder;
  builtAt: string;
  digest: string;
  kind: "linux";
  reference: string;
  runner: string;
  tag: string;
  variant: "docker" | "plain";
};

export class ImageBuildError extends Error {
  readonly _tag = "ImageBuildError";

  constructor(
    readonly operation: string,
    readonly tag: string,
    detail: string,
    options?: ErrorOptions,
  ) {
    super(`Could not ${operation} ${tag}: ${detail}`, options);
    this.name = "ImageBuildError";
  }
}

export const LINUX_IMAGE_NAME = "localhost/hydra/runner-linux";

const DOCKER_SUFFIX = "-docker";
const IMAGES_SUBDIR = "images";
const PRIVATE_DIR = 0o700;
const PRIVATE_FILE = 0o600;
const BUILD_TIMEOUT_MS = 60 * 60 * 1000;
const INSPECT_TIMEOUT_MS = 60 * 1000;
const STDERR_TAIL_LINES = 20;
const MS_PER_SECOND = 1000;
const DIGEST = /^sha256:[0-9a-f]{64}$/;
const BUILDER_DRIVER: Record<ImageBuilder, DriverId> = { container: "apple-container", podman: "podman-gvisor" };
const containerInspect = array(object({ configuration: object({ descriptor: object({ digest: string() }) }) }));

export function linuxImageTag(options: LinuxImageOptions): string {
  const variant = options.docker ? DOCKER_SUFFIX : "";
  return `${LINUX_IMAGE_NAME}${variant}:${LINUX_IMAGE_PINS.runner.version}-${options.arch}`;
}

export function buildArgv(builder: ImageBuilder, options: LinuxImageOptions, context: string): readonly string[] {
  const argv = [
    builder,
    "build",
    "--platform",
    `linux/${options.arch}`,
    "--file",
    join(context, CONTAINERFILE),
    "--tag",
    linuxImageTag(options),
    ...(builder === "container" ? ["--progress", "plain"] : []),
    context,
  ];
  return guardArgv(BUILDER_DRIVER[builder], argv);
}

function inspectArgv(builder: ImageBuilder, tag: string): readonly string[] {
  const argv =
    builder === "container"
      ? ["container", "image", "inspect", tag]
      : ["podman", "image", "inspect", "--format", "{{.Digest}}", tag];
  return guardArgv(BUILDER_DRIVER[builder], argv);
}

export function deleteImageArgv(builder: ImageBuilder, reference: string): readonly string[] {
  const argv =
    builder === "container" ? ["container", "image", "delete", reference] : ["podman", "image", "rm", reference];
  return guardArgv(BUILDER_DRIVER[builder], argv);
}

export function isLinuxImageRecord(record: ImageRecord): boolean {
  const repository = record.reference.slice(0, record.reference.indexOf("@"));
  const ours = repository === LINUX_IMAGE_NAME || repository === `${LINUX_IMAGE_NAME}${DOCKER_SUFFIX}`;
  return ours && record.tag.startsWith(`${repository}:`) && record.reference === `${repository}@${record.digest}`;
}

function writeBuildContext(options: LinuxImageOptions, context: string): void {
  writeFileSync(join(context, CONTAINERFILE), renderContainerfile(options), { mode: PRIVATE_FILE });
  const guest = join(context, GUEST_CONTEXT_DIR);
  mkdirSync(guest, { mode: PRIVATE_DIR });
  for (const file of guestFiles(guestLayout(options.docker))) {
    const path = join(guest, file.name);
    writeFileSync(path, file.content);
    chmodSync(path, file.mode);
  }
}

export async function buildLinuxImage(build: LinuxImageBuild): Promise<ImageRecord> {
  const tag = linuxImageTag(build);
  const context = mkdtempSync(join(tmpdir(), "hydra-image-"));
  try {
    writeBuildContext(build, context);
    const argv = buildArgv(build.builder, build, context);
    const built = await runTool(argv, { stream: true, timeoutMs: BUILD_TIMEOUT_MS }, "build", tag);
    if (built.exitCode !== 0) throw new ImageBuildError("build", tag, failure(build.builder, built));
  } finally {
    rmSync(context, { force: true, recursive: true });
  }

  const argv = inspectArgv(build.builder, tag);
  const inspected = await runTool(argv, { stream: false, timeoutMs: INSPECT_TIMEOUT_MS }, "inspect", tag);
  if (inspected.exitCode !== 0) throw new ImageBuildError("inspect", tag, failure(build.builder, inspected));
  const digest = parseDigest(build.builder, inspected.stdout);
  if (!digest) throw new ImageBuildError("read the digest of", tag, `${build.builder} printed no sha256 digest`);

  const record: ImageRecord = {
    arch: build.arch,
    builder: build.builder,
    builtAt: new Date().toISOString(),
    digest,
    kind: "linux",
    reference: `${tag.slice(0, tag.lastIndexOf(":"))}@${digest}`,
    runner: LINUX_IMAGE_PINS.runner.version,
    tag,
    variant: build.docker ? "docker" : "plain",
  };
  writeImageRecord(build.home, record);
  return record;
}

export function imageRecordPath(home: string, digest: string): string {
  return join(home, IMAGES_SUBDIR, `${digest.replace(":", "-")}.json`);
}

function writeImageRecord(home: string, record: ImageRecord): void {
  mkdirSync(join(home, IMAGES_SUBDIR), { mode: PRIVATE_DIR, recursive: true });
  const path = imageRecordPath(home, record.digest);
  const staged = `${path}.${process.pid}.tmp`;
  try {
    writeFileSync(staged, `${JSON.stringify(record, null, 2)}\n`, { flag: "wx", mode: PRIVATE_FILE });
    renameSync(staged, path);
  } finally {
    rmSync(staged, { force: true });
  }
}

function parseDigest(builder: ImageBuilder, stdout: string): string | undefined {
  const digest = builder === "container" ? containerDigest(stdout) : stdout.trim();
  return digest && DIGEST.test(digest) ? digest : undefined;
}

function containerDigest(stdout: string): string | undefined {
  try {
    const [image] = containerInspect(JSON.parse(stdout));
    return image?.configuration.descriptor.digest;
  } catch {
    return undefined;
  }
}

function failure(builder: ImageBuilder, result: ToolResult): string {
  const tail = result.stderr.trim().split("\n").slice(-STDERR_TAIL_LINES).join("\n");
  return `${builder} exited with code ${result.exitCode}${tail ? `\n${tail}` : ""}`;
}

export async function runTool(
  argv: readonly string[],
  options: ToolOptions,
  operation: string,
  tag: string,
): Promise<ToolResult> {
  const result = await startTool(argv, options, operation, tag);
  if (!result.timedOut) return { exitCode: result.exitCode, stderr: result.stderr, stdout: result.stdout };
  const limit = `${argv[0]} was stopped by SIGKILL after at most ${options.timeoutMs / MS_PER_SECOND} s`;
  return { exitCode: result.exitCode, stderr: `${result.stderr}\n${limit}`, stdout: result.stdout };
}

async function startTool(argv: readonly string[], options: ToolOptions, operation: string, tag: string) {
  try {
    return await runProcess(argv, { echo: options.stream, timeoutMs: options.timeoutMs });
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new ImageBuildError(operation, tag, `${argv[0]} could not start (${reason})`, { cause: error });
  }
}
