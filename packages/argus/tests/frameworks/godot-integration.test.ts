import { expect, test } from "bun:test";
import type { EvidenceSink } from "../../src/analysis/contracts";
import { createAnalysis } from "../../src/composition/analysis";
import type { Project, SourceFile } from "../../src/domain/source-target";
import { ProjectScanner } from "../../src/services/ProjectScanner";
import { writeJson } from "../../src/storage/EvaluationStore";
import { cli, fixture } from "../helpers";

const SCRIPTS = 8;
const METHODS = 4;

function sink(): EvidenceSink & { related: Map<string, string> } {
  const related = new Map<string, string>();
  return {
    related,
    add(path, source) {
      related.set(path, source);
      return true;
    },
    note() {},
  };
}

function countFileScans(project: Project): () => number {
  let scans = 0;
  const files = project.files;
  const counted = new Map<string, SourceFile>(files);
  counted.values = () => {
    scans++;
    return files.values();
  };
  project.files = counted;
  return () => scans;
}

function git(cwd: string, ...args: string[]): void {
  const result = Bun.spawnSync(["git", ...args], {
    cwd,
    env: { ...Bun.env, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null" },
    stdout: "pipe",
    stderr: "pipe",
  });
  if (result.exitCode) throw new Error(result.stderr.toString());
}

test("scene wiring for every method comes from one scene index per project", async () => {
  const f = fixture();
  for (let script = 0; script < SCRIPTS; script++) {
    const methods = Array.from({ length: METHODS }, (_, method) => `func m${method}():\n\treturn ${method}\n`);
    f.write(`s${script}.gd`, `extends Node\n${methods.join("\n")}`);
    f.write(
      `s${script}.tscn`,
      `[gd_scene format=3]\n[ext_resource type="Script" path="res://s${script}.gd" id="1"]\n[node name="Root" type="Node"]\nscript = ExtResource("1")\n`,
    );
  }
  const project = await new ProjectScanner(createAnalysis()).scan(f.loaded);
  const scans = countFileScans(project);
  const methods = project.targets.filter((target) => target.group === "methods");
  expect(methods).toHaveLength(SCRIPTS * METHODS);
  for (const method of methods) {
    const evidence = sink();
    project.analysis.frameworkEvidence(project, method, evidence);
    expect([...evidence.related.keys()]).toEqual([method.path.replace(".gd", ".tscn")]);
  }
  expect(scans()).toBe(1);
});

test("a baseline scene that only parses as text does not stop a change review", async () => {
  const f = fixture("all");
  writeJson(f.loaded.path, f.loaded.config);
  f.write("player.gd", "extends Node\nfunc speed():\n\treturn 1\n");
  f.write(
    "player.tscn",
    '[gd_scene format=3]\n[ext_resource type="Script" path="res://player.gd" id="1"]\n[node name="Root" type="Node"\nscript = ExtResource("1")\n',
  );
  git(f.loaded.root, "init", "--quiet");
  git(f.loaded.root, "add", ".");
  git(
    f.loaded.root,
    "-c",
    "user.name=Fixture",
    "-c",
    "user.email=fixture@example.invalid",
    "-c",
    "commit.gpgsign=false",
    "commit",
    "--quiet",
    "-m",
    "broken scene",
  );
  f.write("player.gd", "extends Node\nfunc speed():\n\treturn 2\n");
  f.write(
    "player.tscn",
    '[gd_scene format=3]\n[ext_resource type="Script" path="res://player.gd" id="1"]\n[node name="Root" type="Node"]\nscript = ExtResource("1")\n',
  );
  const result = await cli(f.loaded.root, ["check", "--config", f.loaded.path, "--base", "HEAD", "--json"]);
  expect(result.stderr).not.toContain("syntax not understood");
  expect(result.code).toBe(0);
  const changes = JSON.parse(result.stdout).results.filter((item: { group: string }) => item.group === "changes");
  expect(changes.map((item: { path: string }) => item.path).sort()).toEqual(["player.gd", "player.tscn"]);
});
