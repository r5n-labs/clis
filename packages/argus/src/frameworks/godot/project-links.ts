import type { Project, SourceFile } from "../../domain/source-target";
import { GODOT_RESOURCE_ADAPTER_ID } from "../../formats/godot-resource/GodotResourceAdapter";
import { attribute, parseResource, resourceSections } from "../../formats/godot-resource/parser";

const SCENE_EXTENSION = ".tscn";
const ROOT_NODE = ".";
const sceneIndexes = new WeakMap<Project, ReadonlyMap<string, readonly SourceFile[]>>();
const attachments = new WeakMap<Project, Map<string, string | undefined>>();
let parsedAutoloads: Readonly<{ source: string; autoloads: Record<string, string> }> | undefined;

export function autoloads(source: string): Record<string, string> {
  if (!source) return {};
  if (parsedAutoloads?.source !== source) parsedAutoloads = { source, autoloads: readAutoloads(source) };
  return parsedAutoloads.autoloads;
}

export function attachedScript(project: Project, path: string, nodePath = ROOT_NODE): string | undefined {
  const known = attachments.get(project) ?? new Map<string, string | undefined>();
  attachments.set(project, known);
  const key = `${path}:${nodePath}`;
  if (!known.has(key)) known.set(key, findAttachedScript(project, path, nodePath, new Set()));
  return known.get(key);
}

function readAutoloads(source: string): Record<string, string> {
  const section = parseResource("project.godot", source).find((entry) => entry.kind === "autoload");
  return Object.fromEntries(
    [...(section?.properties ?? [])].flatMap(([name, value]) =>
      value.string?.startsWith("*res://") ? [[name, value.string.slice(1)]] : [],
    ),
  );
}

function findAttachedScript(
  project: Project,
  path: string,
  nodePath: string,
  visited: Set<string>,
): string | undefined {
  const key = `${path}:${nodePath}`;
  if (visited.has(key)) return undefined;
  visited.add(key);
  const file = project.files.get(path);
  if (file?.adapterId !== GODOT_RESOURCE_ADAPTER_ID) return undefined;
  const records = resourceSections(file);
  const nodes = records.filter((entry) => entry.kind === "node" || entry.kind === "resource");
  const matches = nodes.filter((entry) => {
    if (nodePath === ROOT_NODE) return entry.kind === "resource" || attribute(entry, "parent") === undefined;
    const name = attribute(entry, "name");
    if (nodePath.startsWith("%"))
      return name === nodePath.slice(1) && entry.properties.get("unique_name_in_owner")?.text === "true";
    const parent = attribute(entry, "parent");
    return (parent === "." ? name : `${parent}/${name}`) === nodePath;
  });
  if (matches.length !== 1) return undefined;
  const node = matches[0];
  if (!node) return undefined;
  const script = node.properties.get("script")?.reference;
  const instance = node.attributes.get("instance")?.reference;
  const scriptId = script?.kind === "ext_resource" ? script.id : undefined;
  const instanceId = instance?.kind === "ext_resource" ? instance.id : undefined;
  const id = scriptId ?? instanceId;
  if (id === undefined) return undefined;
  const reference = records.find((entry) => entry.kind === "ext_resource" && attribute(entry, "id") === id);
  const resource = reference ? attribute(reference, "path") : undefined;
  if (!resource?.startsWith("res://")) return undefined;
  const resourcePath = resource.slice("res://".length);
  return scriptId ? resourcePath : findAttachedScript(project, resourcePath, ROOT_NODE, visited);
}

export function scenesForScript(project: Project, script: string): readonly SourceFile[] {
  let index = sceneIndexes.get(project);
  if (!index) {
    index = sceneIndex(project);
    sceneIndexes.set(project, index);
  }
  return index.get(script) ?? [];
}

function sceneIndex(project: Project): ReadonlyMap<string, readonly SourceFile[]> {
  const scenes = new Map<string, SourceFile[]>();
  for (const file of project.files.values()) {
    if (!file.path.endsWith(SCENE_EXTENSION)) continue;
    const script = attachedScript(project, file.path);
    if (script === undefined) continue;
    const attached = scenes.get(script);
    if (attached) attached.push(file);
    else scenes.set(script, [file]);
  }
  return scenes;
}
