import { hashContract } from "../../domain/contract";
import { sha256Hex } from "../../domain/hash";
import { snapshotBytes } from "../sleep-ledger";
import type { FileSnapshot } from "../sleep-ledger-types";
import type { SnapshotEntry } from "./types";

export function integrityProblems(entry: SnapshotEntry): string[] {
  if (entry.kind === "restore") {
    return entry.written.flatMap(({ before, path }) => (before === null ? [] : mismatch(path, before)));
  }
  const { artifacts, context, contract } = entry;
  return [
    ...(hashContract(contract.text) === contract.sha256 ? [] : ["the contract text does not match its SHA-256"]),
    ...artifacts.flatMap(({ file, path }) => mismatch(path, file)),
    ...(sha256Hex(context.text) === context.sha256 ? [] : ["the context pack does not match its SHA-256"]),
  ];
}

function mismatch(path: string, file: FileSnapshot): string[] {
  return sha256Hex(snapshotBytes(file)) === file.sha256 ? [] : [`${path} does not match its SHA-256`];
}
