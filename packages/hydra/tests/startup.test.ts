import { describe, expect, test } from "bun:test";
import { type RequestKind, requestKind } from "../src/startup";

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
  { argv: ["legacy", "status"], kind: "read" },
  { argv: ["legacy", "logs", "default", "build-1"], kind: "read" },
  { argv: ["legacy", "profile", "list"], kind: "read" },
  { argv: ["service", "print", "--host"], kind: "read" },
  { argv: ["migrate", "--dry-run"], kind: "read" },
  { argv: ["--", "legacy", "status"], kind: "read" },
  { argv: ["--interactive"], kind: "write" },
  { argv: ["-h", "-i"], kind: "write" },
  { argv: ["-i", "-h", "true"], kind: "write" },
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
