import type { SourceCapabilities } from "../../analysis/contracts";
import { SourceAdapter } from "../../analysis/contracts";
import type { Project, SourceFile, SourceTarget } from "../../domain/source-target";
import { GodotResourceContext } from "./GodotResourceContext";
import { loadResourceParser, parseResource, rememberSections } from "./parser";

export const GODOT_RESOURCE_ADAPTER_ID = "godot-resource";

export class GodotResourceAdapter extends SourceAdapter {
  readonly id = GODOT_RESOURCE_ADAPTER_ID;
  readonly language = "Godot project data";

  supports(path: string): boolean {
    return /\.(tres|tscn)$/.test(path);
  }

  async parse(path: string, source: string): Promise<SourceFile> {
    await loadResourceParser();
    const sections = parseResource(path, source);
    const references = [
      ...new Set(
        sections
          .flatMap((section) => [
            ...section.strings,
            ...[...section.attributes.values()].flatMap((value) => (value.string ? [value.string] : [])),
          ])
          .filter((value) => value.startsWith("res://")),
      ),
    ];
    const target: SourceTarget = {
      id: `resources:${path}`,
      group: "resources",
      path,
      name: path,
      owner: path,
      line: 1,
      endLine: source.split("\n").length,
      source,
      comments: "",
      declarations: [],
      references,
      calls: [],
    };
    const file = this.sourceFile({ path, source, references, targets: [target] });
    rememberSections(file, sections);
    return file;
  }

  createContext(project: Project): SourceCapabilities {
    const context = new GodotResourceContext(project, this.id);
    return { references: context, literalUsages: (literal) => context.literalUsages(literal) };
  }
}
