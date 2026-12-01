import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { type RequestKind, requestKind, requestsJson } from "../src/startup";

const CLI_PATH = resolve(import.meta.dir, "../src/cli.ts");
const FAILURE = 1;
const roots: string[] = [];

const URL = "https://github.com/acme/app";

const requests: { argv: string[]; kind: RequestKind }[] = [
  { argv: [], kind: "help" },
  { argv: ["--help"], kind: "help" },
  { argv: ["-h", "--version"], kind: "help" },
  { argv: ["-v", "-i"], kind: "help" },
  { argv: ["--"], kind: "help" },
  { argv: ["help", "legacy", "remove"], kind: "help" },
  { argv: ["--", "help"], kind: "help" },
  { argv: ["legacy", "remove", "--help"], kind: "help" },
  { argv: ["--help", "legacy"], kind: "help" },
  { argv: ["legacy", "remove", "default", "build-1", "-h"], kind: "help" },
  { argv: ["legacy", "profile", "remove", "default", "--help"], kind: "help" },
  { argv: ["--help", "legacy", "--", "halt"], kind: "help" },
  { argv: ["--help", "--", "legacy"], kind: "help" },
  { argv: ["--", "legacy", "halt", "--help"], kind: "help" },
  { argv: ["--help", "legacy", "halt"], kind: "help" },
  { argv: ["--help", "legacy", "profile", "list"], kind: "help" },
  { argv: ["--help", "legacy", "remove", "default"], kind: "help" },
  { argv: ["-h", "legacy", "halt", "default", "build-1"], kind: "help" },
  { argv: ["--help", "--", "legacy", "halt", "default"], kind: "help" },
  { argv: ["doctor"], kind: "diagnose" },
  { argv: ["--", "doctor"], kind: "diagnose" },
  { argv: ["driver", "check", "tart"], kind: "diagnose" },
  { argv: ["host", "serve", "--budget", "/etc/hydra/host.json"], kind: "diagnose" },
  { argv: ["host-budget", "print"], kind: "diagnose" },
  { argv: ["toolchain", "verify"], kind: "diagnose" },
  { argv: ["toolchain", "print", "--integrity", "sha512-x"], kind: "diagnose" },
  { argv: ["host", "status"], kind: "read" },
  { argv: ["host-budget", "check"], kind: "read" },
  { argv: ["image", "list"], kind: "read" },
  { argv: ["image", "list", "--json"], kind: "read" },
  { argv: ["image", "promote", "golden"], kind: "write" },
  { argv: ["legacy", "status"], kind: "read" },
  { argv: ["legacy", "logs", "default", "build-1"], kind: "read" },
  { argv: ["legacy", "profile", "list"], kind: "read" },
  { argv: ["service", "print", "--host"], kind: "read" },
  { argv: ["migrate", "--dry-run"], kind: "read" },
  { argv: ["--", "legacy", "status"], kind: "read" },
  { argv: ["--interactive"], kind: "write" },
  { argv: ["-h", "-i"], kind: "write" },
  { argv: ["-i", "-h", "true"], kind: "help" },
  { argv: ["--json", "legacy", "status"], kind: "read" },
  { argv: ["legacy", "status", "--json"], kind: "read" },
  { argv: ["legacy", "remove", "default", "-v", "-v"], kind: "write" },
  { argv: ["--unknown", "legacy", "status"], kind: "write" },
  { argv: ["legacy", "init", URL, "--force"], kind: "write" },
  { argv: ["legacy", "profile", "remove", "default"], kind: "write" },
  { argv: ["legacy", "profile", "remove", "list"], kind: "write" },
  { argv: ["legacy", "halt", "default", "status"], kind: "write" },
  { argv: ["legacy", "stop", "--yes"], kind: "write" },
  { argv: ["--", "legacy", "halt", "default", "build-1"], kind: "write" },
  { argv: ["legacy", "halt", "default", "--", "--help"], kind: "write" },
];

describe("requestKind", () => {
  test.each(requests)("$argv is a $kind request", ({ argv, kind }) => {
    expect(requestKind(argv)).toBe(kind);
  });
});

const jsonRequests: { argv: string[]; json: boolean }[] = [
  { argv: ["legacy", "status", "--json"], json: true },
  { argv: ["-j", "legacy", "status"], json: true },
  { argv: ["legacy", "status", "--json=true"], json: true },
  { argv: ["legacy", "status", "-jg"], json: true },
  { argv: ["legacy", "status", "-gj"], json: true },
  { argv: ["legacy", "status", "--json=false"], json: false },
  { argv: ["legacy", "status", "-g"], json: false },
  { argv: ["legacy", "logs", "default", "--", "--json"], json: false },
];

describe("requestsJson", () => {
  test.each(jsonRequests)("$argv requests JSON: $json", ({ argv, json }) => {
    expect(requestsJson(argv)).toBe(json);
  });
});

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { force: true, recursive: true });
});

describe("startup failures", () => {
  test.each(["--json", "--json=true", "-jg"])(
    "an unreadable config.json with %s writes one JSON error",
    async (flag) => {
      const root = mkdtempSync(join(tmpdir(), "hydra-startup-"));
      roots.push(root);
      mkdirSync(join(root, ".hydra"));
      writeFileSync(join(root, ".hydra/config.json"), "{bad");
      const proc = Bun.spawn([process.execPath, CLI_PATH, "--home", join(root, ".hydra"), "legacy", "status", flag], {
        cwd: root,
        env: { ...process.env, HOME: root },
        stderr: "pipe",
        stdout: "pipe",
      });
      const [exitCode, stdout] = await Promise.all([proc.exited, new Response(proc.stdout).text()]);

      expect(exitCode).toBe(FAILURE);
      expect(JSON.parse(stdout)).toMatchObject({ error: { exitCode: FAILURE } });
    },
  );
});
