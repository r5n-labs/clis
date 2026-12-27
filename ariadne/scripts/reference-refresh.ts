import fs from "node:fs";
import { join } from "node:path";
import { requireOwnHome } from "./own-home";
import { inputFile, inputs, loadSource, outcome, plain, type Query } from "./reference-kit";

type Env = Record<string, string>;
type Lock = { text: string; age: number };
type RefreshStory = { home: string; vars: Env; cache: string | null; lock: Lock | null; blocked: boolean };

const MS_PER_SECOND = 1000;
const LOOKS = 1000;
const LOOK_MS = 10;
const RACE_STEP_MS = 25;
const OWNER = /[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/g;
const TIME = /\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z/g;
const NOTING_CHILD = `const fs = require("node:fs");
const told = [process.argv.slice(2), Object.entries(process.env).map(([name, value]) => name + "=" + value).sort()];
fs.writeFileSync(process.env.HOME + "/child.new", JSON.stringify(told));
fs.renameSync(process.env.HOME + "/child.new", process.env.HOME + "/child");
`;
const ENDING_CHILD = `require("node:fs").unlinkSync(process.env.HOME + "/.ari/update.lock");
`;

const readOr = (path: string): string | null => (fs.existsSync(path) ? fs.readFileSync(path, "utf8") : null);

function become(env: Env): void {
  for (const name of Object.keys(process.env)) delete process.env[name];
  Object.assign(process.env, env);
}

function startedChild(home: string): unknown {
  for (let look = 0; look < LOOKS && !fs.existsSync(join(home, "child")); look += 1) Bun.sleepSync(LOOK_MS);
  return JSON.parse(readOr(join(home, "child")) ?? "null");
}

export const refreshQueries: Record<string, Query> = {
  "update-refreshes": async () => {
    const { refreshWhenStale } = await loadSource("services/update/refresh.ts");
    const { startUpdateRefresh } = await loadSource("services/update/session.ts");
    const child = join(process.cwd(), "child.js");
    fs.writeFileSync(child, NOTING_CHILD);
    process.argv[1] = child;
    const lines = (JSON.parse(inputFile(0)) as RefreshStory[]).map(({ blocked, cache, home, lock, vars }) => {
      become({ ...vars, HOME: home, TMPDIR: home });
      requireOwnHome(process.cwd());
      const state = join(home, ".ari");
      const lockFile = join(state, "update.lock");
      fs.mkdirSync(blocked ? home : state, { recursive: true });
      if (blocked) fs.writeFileSync(state, "");
      if (cache !== null) fs.writeFileSync(join(state, "update.json"), cache);
      if (lock !== null) {
        fs.writeFileSync(lockFile, lock.text);
        const written = Date.now() / MS_PER_SECOND - lock.age;
        fs.utimesSync(lockFile, written, written);
      }
      const told = outcome(refreshWhenStale);
      const warnings: string[] = [];
      if (!told.startsWith("ok")) startUpdateRefresh(warnings);
      const seen = told === 'ok "started"' ? startedChild(home) : null;
      const kept = blocked ? null : readOr(join(state, "update.json"));
      const line = JSON.stringify([told, warnings, kept, blocked ? null : readOr(lockFile), seen]);
      return line.replaceAll(home, "<home>").replaceAll(TIME, "<time>").replaceAll(OWNER, "<owner>");
    });
    return plain(lines.join("\n"));
  },
  "refresh-race": async () => {
    const [control = "", name = "", rounds = "", start = ""] = inputs;
    const { refreshWhenStale } = await loadSource("services/update/refresh.ts");
    process.argv[1] = join(control, "child.js");
    fs.writeFileSync(process.argv[1], ENDING_CHILD);
    const won: number[] = [];
    for (let i = 0; i < Number(rounds); i += 1) {
      process.env.HOME = join(control, "homes", String(i));
      process.env.TMPDIR = process.env.HOME;
      requireOwnHome(control);
      while (Date.now() < Number(start) + i * RACE_STEP_MS);
      if (refreshWhenStale() === "started") won.push(i);
    }
    fs.writeFileSync(join(control, `won-${name}`), won.join(" "));
    return "";
  },
};
