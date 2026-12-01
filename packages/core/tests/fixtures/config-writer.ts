import { ConfigManager } from "../../index";

const [path = "", writer = "", count = "0"] = process.argv.slice(2);
const config = new ConfigManager<Record<string, number>>(path, {});

for (let index = 0; index < Number(count); index += 1) config.set(`${writer}-${index}`, index);
