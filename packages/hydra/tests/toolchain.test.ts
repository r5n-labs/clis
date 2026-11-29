import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import manifest from "../package.json";
import { APPLE_CONTAINER_VERSION } from "../src/drivers/apple-container/driver";
import { LINUX_IMAGE_PINS } from "../src/images/pins";
import {
  APPLE_CONTAINER_SIGNER,
  artefactLines,
  InstallScriptError,
  IntegrityError,
  integrityHex,
  renderInstallScript,
  renderWrapper,
  SERVICE_PATH,
  toolchainPins,
} from "../src/toolchain";
import { removeRoots, tempRoot } from "./helpers/host";

const CLI_PATH = resolve(import.meta.dir, "../src/cli.ts");
const DIGEST = Buffer.alloc(64, 0xab);
const INTEGRITY = `sha512-${DIGEST.toString("base64")}`;
const SHA256 = /^[0-9a-f]{64}$/;
const FAILURE = 1;
const roots: string[] = [];

afterEach(() => removeRoots(roots));

async function hydra(argv: readonly string[]) {
  const root = tempRoot(roots, "hydra-toolchain-");
  const proc = Bun.spawn([process.execPath, CLI_PATH, ...argv], {
    cwd: root,
    env: { ...process.env, HOME: root, HYDRA_HOME: join(root, ".hydra") },
    stderr: "pipe",
    stdout: "pipe",
  });
  const [exitCode, stdout, stderr] = await Promise.all([
    proc.exited,
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
  ]);
  return { exitCode, output: stdout + stderr, stdout };
}

async function sh(argv: readonly string[]) {
  const proc = Bun.spawn(["/bin/sh", ...argv], { stderr: "pipe", stdout: "pipe" });
  const [exitCode, stderr] = await Promise.all([proc.exited, new Response(proc.stderr).text()]);
  return { exitCode, stderr };
}

describe("pinned artefacts", () => {
  test("every third-party artefact is a GitHub release pinned by SHA-256, matching the versions Hydra runs", () => {
    const pins = toolchainPins(INTEGRITY);

    for (const artefact of [pins.bun, pins.container, pins.tart, pins.softnet]) {
      expect(artefact.algorithm).toBe("sha256");
      expect(artefact.digest).toMatch(SHA256);
      expect(artefact.url.startsWith("https://github.com/")).toBe(true);
      expect(artefact.url.endsWith(`/${artefact.file}`)).toBe(true);
    }
    expect(pins.container.version).toBe(APPLE_CONTAINER_VERSION);
    expect(pins.container.file).toBe(`container-${APPLE_CONTAINER_VERSION}-installer-signed.pkg`);
    expect(pins.bun.version).toBe(LINUX_IMAGE_PINS.bun.version);
    expect(pins.bun.url).toContain(`/bun-v${pins.bun.version}/`);
  });

  test("Hydra's own tarball comes from the npm registry at this version, checked by the registry's sha512", () => {
    const { hydra: tarball } = toolchainPins(INTEGRITY);

    expect(tarball).toEqual({
      algorithm: "sha512",
      digest: DIGEST.toString("hex"),
      file: `hydra-${manifest.version}.tgz`,
      url: `https://registry.npmjs.org/@r5n/hydra/-/hydra-${manifest.version}.tgz`,
      version: manifest.version,
    });
  });

  test.each([
    "sha256-47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU=",
    "sha1-2jmj7l5rSw0yVb/vlWAYkK/YBwk=",
    `sha512-${Buffer.alloc(32).toString("base64")}`,
    `${INTEGRITY} ${INTEGRITY}`,
    DIGEST.toString("hex"),
  ])("refuses %p as an integrity value", (integrity) => {
    expect(() => integrityHex(integrity)).toThrow(IntegrityError);
  });

  test("the published package runs on Bun alone, because its build bundles every dependency", () => {
    const fields = manifest as Record<string, unknown>;

    expect(fields.dependencies).toBeUndefined();
    expect(fields.optionalDependencies).toBeUndefined();
    expect(fields.peerDependencies).toBeUndefined();
    expect(manifest.bin.hydra).toBe("dist/cli.js");
    expect(manifest.files).toContain("dist");
  });
});

describe("hydra toolchain print", () => {
  test("lists each artefact to download with its algorithm, digest and URL", async () => {
    const { exitCode, stdout } = await hydra(["toolchain", "print", "--integrity", INTEGRITY]);

    expect(exitCode).toBe(0);
    expect(stdout).toBe(artefactLines(toolchainPins(INTEGRITY)));
    expect(
      stdout
        .trimEnd()
        .split("\n")
        .map((line) => line.split(" ").length),
    ).toEqual([4, 4, 4, 4, 4]);
  });

  test("needs the registry's integrity and names where to read it", async () => {
    const { exitCode, output } = await hydra(["toolchain", "print"]);

    expect(exitCode).toBe(FAILURE);
    expect(output).toContain("hydra toolchain print needs --integrity");
    expect(output).toContain(`npm view @r5n/hydra@${manifest.version} dist.integrity`);
  });

  test("refuses a script without a stage directory and group, and those flags without --script", async () => {
    const script = await hydra(["toolchain", "print", "--integrity", INTEGRITY, "--script", "--stage", "/var/stage"]);
    const list = await hydra(["toolchain", "print", "--integrity", INTEGRITY, "--group", "acme-ci"]);

    expect(script.exitCode).toBe(FAILURE);
    expect(script.output).toContain("--script needs --stage and --group");
    expect(list.exitCode).toBe(FAILURE);
    expect(list.output).toContain("--stage and --group go with --script");
  });
});

describe("the root install script", () => {
  const options = { group: "acme-ci", pins: toolchainPins(INTEGRITY), stage: "/var/stage" };

  test("is valid sh, checks every artefact's digest and refuses quarantined downloads before using them", async () => {
    const root = tempRoot(roots);
    const script = join(root, "install.sh");
    writeFileSync(script, renderInstallScript(options));
    const text = renderInstallScript(options);

    expect((await sh(["-n", script])).exitCode).toBe(0);
    for (const artefact of Object.values(options.pins)) {
      const bits = artefact.algorithm === "sha256" ? 256 : 512;
      expect(text).toContain(`take '${artefact.file}' ${artefact.digest} ${bits}\n`);
    }
    expect(text).toContain('if xattr -p com.apple.quarantine "$file" >/dev/null 2>&1; then');
    expect(text.indexOf("take() {")).toBeLessThan(text.indexOf("take 'bun-darwin-aarch64.zip'"));
    expect(text.indexOf("take 'hydra-")).toBeLessThan(text.indexOf("unzip"));
  });

  test("accepts the Apple container package only when Apple's container team signed it for distribution", () => {
    const text = renderInstallScript(options);

    expect(text).toContain(`grep -q -F '${APPLE_CONTAINER_SIGNER}' "$work/signature"`);
    expect(text).toContain("signed by a developer certificate issued by Apple for distribution");
    expect(text.indexOf("pkgutil --check-signature")).toBeLessThan(text.indexOf("installer -pkg"));
  });

  test("leaves the prefix root-owned, makes softnet setuid root for one group only and records checksums", () => {
    const text = renderInstallScript(options);

    expect(text).toContain('chown -R root:wheel "$prefix/bin" "$prefix/lib" "$prefix/etc" "$prefix/tart.app"');
    expect(text).toContain('install -o root -g "$group" -m 4750 "$work/softnet/softnet" "$prefix/bin/softnet"');
    expect(text.indexOf("chown -R root:wheel")).toBeLessThan(text.indexOf("-m 4750"));
    expect(text).toContain("group='acme-ci'");
    expect(text).toContain('install -o root -g wheel -m 0644 "$work/manifest" "$prefix/etc/toolchain.sha256"');
  });

  test("extracts every archive as root's own files, without the owners, setuid bits or attributes it carries", () => {
    const text = renderInstallScript(options);
    const extractions = text.split("\n").filter((line) => line.includes(" -xzf "));

    expect(extractions).toHaveLength(3);
    for (const line of extractions) expect(line).toStartWith("tar --no-same-owner --no-same-permissions -xzf ");
  });

  test("stops at once when not run as root, before it reads the stage directory", async () => {
    const root = tempRoot(roots);
    const stage = join(root, "stage");
    mkdirSync(stage);
    const script = join(root, "install.sh");
    writeFileSync(script, renderInstallScript({ ...options, stage }));

    const { exitCode, stderr } = await sh([script]);

    expect(exitCode).toBe(FAILURE);
    expect(stderr).toBe("hydra toolchain: run this script as root\n");
    expect(readdirSync(stage)).toEqual([]);
  });

  test.each([
    [{ stage: "stage" }, "--stage must be an absolute path"],
    [{ stage: "/var/stage\nrm -rf /" }, "--stage must be an absolute path"],
    [{ group: "acme ci" }, "--group must be a group name"],
    [{ group: "wheel" }, "--group must be the group of the fleet account"],
    [{ group: "staff" }, "--group must be the group of the fleet account"],
  ])("refuses %p", (override, message) => {
    expect(() => renderInstallScript({ ...options, ...override })).toThrow(InstallScriptError);
    expect(() => renderInstallScript({ ...options, ...override })).toThrow(message);
  });

  test("quotes a stage path so the shell never expands it", () => {
    const text = renderInstallScript({ ...options, stage: "/var/it's $(stage)" });

    expect(text).toContain(`stage='/var/it'\\''s $(stage)'\n`);
  });
});

describe("the hydra wrapper", () => {
  test("refuses root and runs the pinned Bun with a fixed environment, no .env files and no auto-install", async () => {
    const root = tempRoot(roots);
    const wrapper = join(root, "hydra");
    const text = renderWrapper();
    writeFileSync(wrapper, text);

    expect((await sh(["-n", wrapper])).exitCode).toBe(0);
    expect(text).toContain('if [ "$(/usr/bin/id -u)" = 0 ]; then');
    expect(text).toContain(
      `exec /usr/bin/env -i PATH='${SERVICE_PATH.join(":")}' HOME="$home" HYDRA_HOME="$home/.hydra" TART_NO_AUTO_PRUNE=1`,
    );
    expect(text).toContain(
      `'/opt/hydra/bin/bun' '--no-env-file' '--no-install' '/opt/hydra/lib/hydra/${manifest.version}/dist/cli.js' "$@"`,
    );
    expect(text).toContain("cd /\n");
  });
});
