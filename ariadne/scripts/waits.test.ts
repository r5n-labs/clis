import { expect, test } from "bun:test";
import { join } from "node:path";
import { Glob } from "bun";

const SOURCES = join(import.meta.dir, "../src");
const OUTSIDE_THE_RULE = /^(?:platform|testing)\/|_tests\.blood$/;
const FORBIDDEN: Record<string, RegExp> = {
  "a wait that no signal ends":
    /std\.sys\.(?:Clock\.sleep|Process\.(?:run|spawn)\w*|spawn_io|Fs\.\w*lock\w*|read_fd\w*)\(|std\.sys\.Stdio\.read_\w+\(/,
  "a file call with other modes or a wider reach than Node's":
    /std\.sys\.Fs\.(?:write(?:_text|_atomic\w*|_durable\w*|_os)?|remove\w*|make_dir_all|create_dir\w*)\(/,
};

test("services and commands wait and write through the functions of platform/", async () => {
  const found: string[] = [];
  for (const file of new Glob("**/*.blood").scanSync(SOURCES)) {
    if (OUTSIDE_THE_RULE.test(file)) continue;
    const lines = (await Bun.file(join(SOURCES, file)).text()).split("\n");
    for (const [index, line] of lines.entries()) {
      for (const [reason, pattern] of Object.entries(FORBIDDEN)) {
        if (pattern.test(line)) found.push(`${file}:${index + 1} ${reason}: ${line.trim()}`);
      }
    }
  }
  expect(found).toEqual([]);
});
