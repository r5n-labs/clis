import type { EvidenceSource } from "../../analysis/contracts";

export type RuntimeResource = { path: string; kind: "scene" | "resource" | "data"; script?: string };

export interface ScriptRuntime {
  resource(reference: string): RuntimeResource | undefined;
  singleton(name: string): { reference: string; evidence: EvidenceSource } | undefined;
  node(script: string, node: string): { reference: string; evidence: EvidenceSource[] } | undefined;
}

export const STANDALONE_RUNTIME: ScriptRuntime = {
  resource: () => undefined,
  singleton: () => undefined,
  node: () => undefined,
};
