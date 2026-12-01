import { ConfigManager, createCommandFactory, defineCli } from "../../index";

const wait = createCommandFactory()({
  description: "Wait for something that never happens",
  json: true,
  name: "wait",
  run: () => new Promise<void>(() => {}),
});

void defineCli({
  commands: [wait],
  config: new ConfigManager("/nonexistent/config.json", {}),
  name: "unfinished",
}).main();
