import { expect, test } from "bun:test";
import type { EvidenceSink } from "../../src/analysis/contracts";
import { createAnalysis } from "../../src/composition/analysis";
import type { Project, SourceTarget } from "../../src/domain/source-target";
import { ProjectScanner } from "../../src/services/ProjectScanner";
import { fixture } from "../helpers";

const LOCALES = ["en", "pl", "de"];
const KEYS = 60;
const SCRIPTS = 12;
const SCENES = 6;
const INDEX_PASSES = 5;

function key(index: number): string {
  return `ui.label${index}`;
}

function sink() {
  const related = new Map<string, string>();
  const notes: string[] = [];
  const evidence: EvidenceSink = {
    add(path, source) {
      related.set(path, [related.get(path), source].filter(Boolean).join("\n\n"));
      return true;
    },
    note(message) {
      notes.push(message);
    },
  };
  return { evidence, related, notes };
}

function countTargetReads(project: Project): () => number {
  let reads = 0;
  project.targets = new Proxy(project.targets, {
    get(targets, property, receiver) {
      if (typeof property === "string" && /^\d+$/.test(property)) reads++;
      return Reflect.get(targets, property, receiver);
    },
  });
  return () => reads;
}

async function localisedProject() {
  const f = fixture("all");
  for (const locale of LOCALES)
    f.write(
      `locale/${locale}.po`,
      Array.from({ length: KEYS }, (_, index) => `msgid "${key(index)}"\nmsgstr "${locale} ${index}"\n`).join("\n"),
    );
  for (let script = 0; script < SCRIPTS; script++)
    f.write(
      `scripts/s${script}.gd`,
      `extends Node\nfunc label():\n\treturn [tr("${key(script)}"), tr("${key(script + SCRIPTS)}")]\n`,
    );
  for (let scene = 0; scene < SCENES; scene++)
    f.write(
      `scenes/scene${scene}.tscn`,
      `[gd_scene format=3]\n[node name="Root" type="Control"]\n[node name="Title" type="Label" parent="."]\ntext = "${key(scene)}"\n`,
    );
  return new ProjectScanner(createAnalysis()).scan(f.loaded);
}

test("translation evidence indexes each project once instead of rescanning every target per entry", async () => {
  const project = await localisedProject();
  const translations = project.targets.filter((target) => target.group === "translations");
  expect(translations).toHaveLength(KEYS * LOCALES.length);
  const reads = countTargetReads(project);
  for (const target of translations) project.analysis.contribute(project, target, sink().evidence);
  expect(reads()).toBeLessThanOrEqual(INDEX_PASSES * project.targets.length);
});

test("translation evidence keeps parallel entries, literal usages and shared text in catalogue order", async () => {
  const project = await localisedProject();
  const target = project.targets.find((entry) => entry.path === "locale/pl.po" && entry.translation?.id === key(0));
  if (!target) throw new Error("Missing translation target");
  const { evidence, related, notes } = sink();
  project.analysis.contribute(project, target, evidence);
  expect(related.get("locale/en.po")).toContain("en 0");
  expect(related.get("locale/de.po")).toContain("de 0");
  expect(related.get("scripts/s0.gd")).toContain(`tr("${key(0)}")`);
  expect(related.get("scenes/scene0.tscn")).toContain(`text = "${key(0)}"`);
  const shared = related.get("locale/pl.po") ?? "";
  expect(shared).toContain(`Other text used by the same method/resource:\nmsgid "${key(SCRIPTS)}"`);
  expect(shared).not.toContain(`msgid "${key(0)}"`);
  expect(notes).toEqual([
    "Translation usage: 2 of 2 literal-key sites supplied. Computed keys and runtime-selected contexts are not resolved; do not infer UI meaning from the identifier alone.",
  ]);
});

test("change targets of a scene are not counted as extra literal usages of its strings", async () => {
  const project = await localisedProject();
  const scene = project.targets.find((entry) => entry.path === "scenes/scene0.tscn");
  if (!scene) throw new Error("Missing scene target");
  const change: SourceTarget = { ...scene, id: "changes:scenes/scene0.tscn", group: "changes" };
  project.targets.push(change);
  const usages = project.analysis.literalUsages(project, key(0));
  expect(usages.map((usage) => usage.target.id)).toEqual([scene.id, "methods:scripts/s0.gd:s0.label"]);
});
