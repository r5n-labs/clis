import { applyTestPresence } from "./presence";

Object.defineProperty(process.stdin, "isTTY", { value: true });
Object.defineProperty(process.stdout, "isTTY", { value: true });

applyTestPresence();
await import("../../src/cli");
