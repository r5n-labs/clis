import { expect, test } from "bun:test";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { tempDirectoryFactory } from "@r5n/cli-core/testing";
import { renderContainerfile } from "../src/images/containerfile";
import { IMAGE_BUILDERS, runTool } from "../src/images/linux-oci";
import { IMAGE_ARCHES } from "../src/images/pins";
import { EXECUTABLE_MODE, FAILURE, hydraEnv, PRIVATE_FILE, runHydra, SUCCESS } from "./helpers/cli";

const ASSETS = resolve(import.meta.dir, "../assets/guest");
const PERMISSION_BITS = 0o777;
const READABLE_FILE = 0o644;
const GUEST_EXECUTABLE = 0o555;
const DIGEST = `sha256:${"ab12".repeat(16)}`;
const SHORT_TIMEOUT_MS = 200;
const HELD_PIPE_LIMIT_MS = 8000;
const HOST_BUILDER = process.platform === "linux" ? "podman" : "container";

const tempRoot = tempDirectoryFactory("hydra-image-test-");

type Tool = { build?: string; inspect: string };

function fixture(tools: Partial<Record<"container" | "podman", Tool>>) {
  const root = tempRoot();
  const bin = join(root, "bin");
  const home = join(root, "home");
  const log = join(root, "tool.log");
  const copy = join(root, "context");
  mkdirSync(bin);
  for (const [name, tool] of Object.entries(tools)) {
    writeFileSync(
      join(bin, name),
      [
        "#!/bin/sh",
        `printf '%s\\n' "$*" >> '${log}'`,
        'if [ "$1" = build ]; then',
        "  for last; do :; done",
        `  /bin/cp -R "$last" '${copy}'`,
        `  ${tool.build ?? "exit 0"}`,
        "fi",
        `${tool.inspect}`,
      ].join("\n"),
      { mode: EXECUTABLE_MODE },
    );
  }
  return { bin, copy, home, log, root };
}

async function hydra(f: ReturnType<typeof fixture>, argv: readonly string[]) {
  return runHydra(argv, { cwd: f.root, env: hydraEnv(f.root, { PATH: f.bin }) });
}

function toolCalls(f: ReturnType<typeof fixture>): string[] {
  return existsSync(f.log) ? readFileSync(f.log, "utf8").trim().split("\n") : [];
}

function records(f: ReturnType<typeof fixture>): string[] {
  const dir = join(f.home, "images");
  return existsSync(dir) ? readdirSync(dir) : [];
}

const CONTAINER_INSPECT = `echo '[{"id":"x","configuration":{"name":"n","descriptor":{"digest":"${DIGEST}","size":1}},"variants":[]}]'`;

test("image build linux builds with Apple container from a context of the Containerfile and guest files", async () => {
  const f = fixture({ container: { inspect: CONTAINER_INSPECT } });

  const { exitCode, output } = await hydra(f, ["image", "build", "linux", "--arch", "arm64", "--builder", "container"]);

  expect(exitCode).toBe(SUCCESS);
  expect(output).toContain(`localhost/hydra/runner-linux@${DIGEST}`);
  const [build, inspect] = toolCalls(f);
  const context = build?.split(" ").at(-1) ?? "";
  expect(build).toBe(
    `build --platform linux/arm64 --file ${context}/Containerfile --tag localhost/hydra/runner-linux:2.338.2-arm64 --progress plain ${context}`,
  );
  expect(inspect).toBe("image inspect localhost/hydra/runner-linux:2.338.2-arm64");
  expect(existsSync(context)).toBe(false);
  expect(readFileSync(join(f.copy, "Containerfile"), "utf8")).toContain("COPY guest/ /opt/hydra-guest/");
  for (const [file, asset] of [
    ["init", "init.sh"],
    ["accept", "accept.sh"],
    ["ready", "ready.sh"],
    ["canary.sh", "canary.sh"],
  ] as const) {
    expect(readFileSync(join(f.copy, "guest", file), "utf8")).toBe(readFileSync(join(ASSETS, asset), "utf8"));
    expect(statSync(join(f.copy, "guest", file)).mode & PERMISSION_BITS).toBe(GUEST_EXECUTABLE);
  }
  expect(readFileSync(join(f.copy, "guest", "layout"), "utf8")).toContain("HYDRA_DOCKER='0'");

  const recordPath = join(f.home, "images", `${DIGEST.replace(":", "-")}.json`);
  expect(statSync(recordPath).mode & PERMISSION_BITS).toBe(PRIVATE_FILE);
  expect(JSON.parse(readFileSync(recordPath, "utf8"))).toMatchObject({
    arch: "arm64",
    builder: "container",
    digest: DIGEST,
    kind: "linux",
    reference: `localhost/hydra/runner-linux@${DIGEST}`,
    runner: "2.338.2",
    tag: "localhost/hydra/runner-linux:2.338.2-arm64",
    variant: "plain",
  });
});

test("image build linux --docker builds with Podman, reads the manifest digest and replaces an earlier record", async () => {
  const f = fixture({ podman: { inspect: `echo ${DIGEST}` } });
  const recordPath = join(f.home, "images", `${DIGEST.replace(":", "-")}.json`);
  mkdirSync(join(f.home, "images"), { recursive: true });
  writeFileSync(recordPath, "{", { mode: READABLE_FILE });

  const { exitCode } = await hydra(f, [
    "image",
    "build",
    "linux",
    "--docker",
    "--arch",
    "amd64",
    "--builder",
    "podman",
  ]);

  expect(exitCode).toBe(SUCCESS);
  const [build, inspect] = toolCalls(f);
  expect(build).toStartWith("build --platform linux/amd64 --file ");
  expect(build).toContain("--tag localhost/hydra/runner-linux-docker:2.338.2-amd64 ");
  expect(inspect).toBe("image inspect --format {{.Digest}} localhost/hydra/runner-linux-docker:2.338.2-amd64");
  expect(readFileSync(join(f.copy, "guest", "layout"), "utf8")).toContain("HYDRA_DOCKER='1'");
  expect(records(f)).toEqual([`${DIGEST.replace(":", "-")}.json`]);
  expect(statSync(recordPath).mode & PERMISSION_BITS).toBe(PRIVATE_FILE);
  expect(JSON.parse(readFileSync(recordPath, "utf8"))).toMatchObject({ builder: "podman", variant: "docker" });
});

test.each([
  [
    "the build fails",
    { build: "echo 'no space left on device' >&2; exit 2", inspect: CONTAINER_INSPECT },
    "exited with code 2",
  ],
  ["the image has no digest", { inspect: "echo '[]'" }, "container printed no sha256 digest"],
])("image build linux records nothing when %s", async (_case, tool, reason) => {
  const f = fixture({ container: tool });

  const { exitCode, output } = await hydra(f, ["image", "build", "linux", "--arch", "arm64", "--builder", "container"]);

  expect(exitCode).toBe(FAILURE);
  expect(output).toContain(reason);
  expect(records(f)).toEqual([]);
  const context = toolCalls(f)[0]?.split(" ").at(-1) ?? "";
  expect(existsSync(context)).toBe(false);
});

test("a failed build of a Linux image or a Tart golden says to fix the error and run it again", async () => {
  const f = fixture({ container: { build: "echo 'no space left' >&2; exit 3", inspect: CONTAINER_INSPECT } });
  writeFileSync(join(f.bin, "tart"), "#!/bin/sh\necho 'tart refuses' >&2\nexit 1\n", { mode: EXECUTABLE_MODE });
  const pinned = `ghcr.io/acme/macos-base:26@sha256:${"ab".repeat(32)}`;

  const linux = await hydra(f, ["image", "build", "linux", "--arch", "arm64", "--builder", "container"]);
  const golden = await hydra(f, ["image", "build", "macos", "--base", pinned]);

  expect(linux.exitCode).toBe(FAILURE);
  expect(linux.output).toContain("no space left");
  expect(golden.exitCode).toBe(FAILURE);
  expect(golden.output).toContain("tart refuses");
  for (const result of [linux, golden]) expect(result.output).toContain("Fix the build error above and run it again");
});

test("image build linux without --builder builds and records with this host's tool", async () => {
  const f = fixture({ container: { inspect: CONTAINER_INSPECT }, podman: { inspect: `echo ${DIGEST}` } });

  const { exitCode } = await hydra(f, ["image", "build", "linux", "--arch", "arm64"]);

  expect(exitCode).toBe(SUCCESS);
  const recordPath = join(f.home, "images", `${DIGEST.replace(":", "-")}.json`);
  expect(JSON.parse(readFileSync(recordPath, "utf8"))).toMatchObject({ builder: HOST_BUILDER });
});

test.each(IMAGE_BUILDERS)("image build linux fails and records nothing when %s is not installed", async (builder) => {
  const f = fixture({});

  const { exitCode, output } = await hydra(f, ["image", "build", "linux", "--arch", "arm64", "--builder", builder]);

  expect(exitCode).toBe(FAILURE);
  expect(output).toContain(`${builder} could not start`);
  expect(records(f)).toEqual([]);
});

test("image build linux --dry-run prints the Containerfile and this host's build command, and runs no tool", async () => {
  const f = fixture({ container: { inspect: CONTAINER_INSPECT }, podman: { inspect: `echo ${DIGEST}` } });

  const { exitCode, output } = await hydra(f, ["image", "build", "linux", "--arch", "arm64", "--dry-run"]);

  expect(exitCode).toBe(SUCCESS);
  expect(output).toStartWith("FROM docker.io/library/ubuntu:24.04@sha256:");
  expect(output).toContain(`${HOST_BUILDER} build --platform linux/arm64 --file <context>/Containerfile`);
  expect(toolCalls(f)).toEqual([]);
  expect(existsSync(f.home)).toBe(false);
});

test.each([
  [["image", "build", "windows"], 'Unknown image "windows"'],
  [["image", "build", "macos"], "A Tart golden needs --base <registry image@sha256:digest>"],
  [["image", "build", "macos", "--base", "ghcr.io/acme/macos-base:latest"], "A Tart golden needs --base"],
  [["image", "build", "linux", "--arch", "riscv64"], 'Unknown architecture "riscv64"'],
  [["image", "build", "linux", "--builder", "docker"], 'Unknown image builder "docker"'],
])("image build refuses %p", async (argv, message) => {
  const f = fixture({});

  const { exitCode, output } = await hydra(f, argv);

  expect(exitCode).toBe(FAILURE);
  expect(output).toContain(message);
});

test.each(IMAGE_ARCHES.flatMap((arch) => [false, true].map((docker) => ({ arch, docker }))))(
  "the $arch image (docker: $docker) starts from a pinned base and checks every download",
  (options) => {
    const containerfile = renderContainerfile(options);
    const steps = containerfile.split("\n");

    expect(steps[0]).toMatch(/^FROM \S+@sha256:[0-9a-f]{64}$/);
    expect(containerfile).not.toMatch(/^USER /m);
    expect(containerfile).toContain("useradd --uid 1001 --gid 1001 ");
    expect(containerfile).toContain('test "$(id -g runner)" = 1001');
    const downloads = [...containerfile.matchAll(/--output (\S+) (\S+)/g)];
    expect(downloads.length).toBeGreaterThanOrEqual(options.docker ? 6 : 5);
    for (const [, target, url] of downloads) {
      expect(url).toStartWith("https://");
      expect(containerfile).toMatch(new RegExp(`echo "[0-9a-f]{64}  ${target}" \\| sha256sum --check --strict -`));
      expect(url).not.toMatch(options.arch === "arm64" ? /x64/ : /arm64|aarch64/);
    }
    const dockerPackages = [
      ...containerfile.matchAll(/ (docker-ce|docker-ce-cli|containerd\.io|docker-buildx-plugin)=\S+/g),
    ];
    expect(dockerPackages.length).toBe(options.docker ? 4 : 0);
  },
);

test("a tool past its time limit is killed even when a child it started still holds its output open", async () => {
  const started = Date.now();

  const result = await runTool(
    ["/bin/sh", "-c", "trap '' TERM; /bin/sleep 10 & /bin/sleep 10"],
    { stream: false, timeoutMs: SHORT_TIMEOUT_MS },
    "build",
    "localhost/hydra/runner-linux:test",
  );

  expect(Date.now() - started).toBeLessThan(HELD_PIPE_LIMIT_MS);
  expect(result.exitCode).not.toBe(SUCCESS);
  expect(result.stderr).toContain(`/bin/sh was stopped by SIGKILL after at most ${SHORT_TIMEOUT_MS / 1000} s`);
});
