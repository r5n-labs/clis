import { describe, expect, test } from "bun:test";
import { type RequestKind, requestKind } from "../src/startup";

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
  { argv: ["--help", "remove"], kind: "help" },
  { argv: ["remove", "default", "build-1", "-h"], kind: "help" },
  { argv: ["profile", "remove", "default", "--help"], kind: "help" },
  { argv: ["--help", "stop", "--", "build-1"], kind: "help" },
  { argv: ["--help", "--", "stop"], kind: "help" },
  { argv: ["--", "stop", "--help"], kind: "help" },
  { argv: ["doctor"], kind: "diagnose" },
  { argv: ["--", "doctor"], kind: "diagnose" },
  { argv: ["driver", "check", "tart"], kind: "diagnose" },
  { argv: ["host", "serve", "--budget", "/etc/hydra/host.json"], kind: "diagnose" },
  { argv: ["host-budget", "print"], kind: "diagnose" },
  { argv: ["toolchain", "verify"], kind: "diagnose" },
  { argv: ["toolchain", "print", "--integrity", "sha512-x"], kind: "diagnose" },
  { argv: ["host", "status"], kind: "read" },
  { argv: ["host-budget", "check"], kind: "read" },
  { argv: ["status"], kind: "read" },
  { argv: ["logs", "default", "build-1"], kind: "read" },
  { argv: ["profile", "list"], kind: "read" },
  { argv: ["service", "print", "--host"], kind: "read" },
  { argv: ["migrate", "--dry-run"], kind: "read" },
  { argv: ["--help", "profile", "list"], kind: "read" },
  { argv: ["--", "status"], kind: "read" },
  { argv: ["--interactive"], kind: "write" },
  { argv: ["-h", "-i"], kind: "write" },
  { argv: ["-i", "-h", "true"], kind: "write" },
  { argv: ["--unknown", "status"], kind: "write" },
  { argv: ["init", URL, "--force"], kind: "write" },
  { argv: ["profile", "remove", "default"], kind: "write" },
  { argv: ["--help", "remove", "default"], kind: "write" },
  { argv: ["-h", "stop", "default", "build-1"], kind: "write" },
  { argv: ["--help", "--", "stop", "default"], kind: "write" },
  { argv: ["--", "stop", "default", "build-1"], kind: "write" },
  { argv: ["stop", "default", "--", "--help"], kind: "write" },
];

describe("requestKind", () => {
  test.each(requests)("$argv is a $kind request", ({ argv, kind }) => {
    expect(requestKind(argv)).toBe(kind);
  });
});
