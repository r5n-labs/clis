import { describe, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tempDirectoryFactory } from "@r5n/cli-core/testing";
import { type RequestKind, requestKind, requestsJson } from "../src/startup";
import { CLI_PATH, FAILURE } from "./helpers/cli";

const URL = "https://github.com/acme/app";

const requests: { argv: string[]; kind: RequestKind }[] = [
  { argv: [], kind: "help" },
  { argv: ["--help"], kind: "help" },
  { argv: ["-h", "--version"], kind: "help" },
  { argv: ["-v", "-i"], kind: "help" },
  { argv: ["--"], kind: "help" },
  { argv: ["help", "remove"], kind: "help" },
  { argv: ["--", "help"], kind: "help" },
  { argv: ["remove", "--help"], kind: "help" },
  { argv: ["remove", "default", "build-1", "-h"], kind: "help" },
  { argv: ["profile", "remove", "default", "--help"], kind: "help" },
  { argv: ["--", "stop", "--help"], kind: "help" },
  { argv: ["--help", "stop"], kind: "help" },
  { argv: ["--help", "profile", "list"], kind: "help" },
  { argv: ["--help", "remove", "default"], kind: "help" },
  { argv: ["-h", "stop", "default", "build-1"], kind: "help" },
  { argv: ["--help", "--", "stop", "default"], kind: "help" },
  { argv: ["doctor"], kind: "diagnose" },
  { argv: ["--", "doctor"], kind: "diagnose" },
  { argv: ["status"], kind: "read" },
  { argv: ["logs", "default", "build-1"], kind: "read" },
  { argv: ["profile", "list"], kind: "read" },
  { argv: ["--", "status"], kind: "read" },
  { argv: ["--interactive"], kind: "write" },
  { argv: ["-h", "-i"], kind: "write" },
  { argv: ["-i", "-h", "true"], kind: "help" },
  { argv: ["--json", "status"], kind: "read" },
  { argv: ["status", "--json"], kind: "read" },
  { argv: ["remove", "default", "-v", "-v"], kind: "write" },
  { argv: ["--unknown", "status"], kind: "write" },
  { argv: ["init", URL, "--force"], kind: "write" },
  { argv: ["profile", "remove", "default"], kind: "write" },
  { argv: ["profile", "remove", "list"], kind: "write" },
  { argv: ["stop", "default", "status"], kind: "write" },
  { argv: ["stop", "--yes"], kind: "write" },
  { argv: ["--", "stop", "default", "build-1"], kind: "write" },
  { argv: ["stop", "default", "--", "--help"], kind: "write" },
];

describe("requestKind", () => {
  test.each(requests)("$argv is a $kind request", ({ argv, kind }) => {
    expect(requestKind(argv)).toBe(kind);
  });
});

const jsonRequests: { argv: string[]; json: boolean }[] = [
  { argv: ["status", "--json"], json: true },
  { argv: ["-j", "status"], json: true },
  { argv: ["status", "--json=true"], json: true },
  { argv: ["status", "-jg"], json: true },
  { argv: ["status", "-gj"], json: true },
  { argv: ["status", "--json=false"], json: false },
  { argv: ["status", "-g"], json: false },
  { argv: ["logs", "default", "--", "--json"], json: false },
];

describe("requestsJson", () => {
  test.each(jsonRequests)("$argv requests JSON: $json", ({ argv, json }) => {
    expect(requestsJson(argv)).toBe(json);
  });
});

const tempRoot = tempDirectoryFactory("hydra-startup-");

describe("startup failures", () => {
  test.each(["--json", "--json=true", "-jg"])(
    "an unreadable config.json with %s writes one JSON error",
    async (flag) => {
      const root = tempRoot();
      mkdirSync(join(root, ".hydra"));
      writeFileSync(join(root, ".hydra/config.json"), "{bad");
      const proc = Bun.spawn([process.execPath, CLI_PATH, "--home", join(root, ".hydra"), "status", flag], {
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
