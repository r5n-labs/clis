import { readFileSync, renameSync, writeFileSync } from "node:fs";

const [path = ""] = process.argv.slice(2);
const temporary = `${path}.replacement`;
const content = readFileSync(path);
const replace = (): void => {
  writeFileSync(temporary, content);
  renameSync(temporary, path);
};

replace();
process.stdout.write("replacing");
while (true) replace();
