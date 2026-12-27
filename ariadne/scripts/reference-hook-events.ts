import fs from "node:fs";
import { dirname, join } from "node:path";
import { requireInside, requireOwnHome } from "./own-home";
import type { Act } from "./reference-guard";
import { loadSource } from "./reference-kit";
import { filesUnder } from "./reference-store";

type Payload = string | object;

const ROOT_MARK = "<root>";
const HOME_SUFFIX = ".home";
const USER_STATE = ".ari";

export async function hookActs(root: string): Promise<Record<string, Act>> {
  const { agentHooksText } = await loadSource("services/hooks/install.ts");
  const { hookAdapter, respondToHook } = await loadSource("services/hooks/registry.ts");
  const placed = (text: string) => text.replaceAll(ROOT_MARK, root);
  const home = (): string => {
    const own = process.env.HOME ?? "";
    requireOwnHome(process.cwd());
    requireInside(root + HOME_SUFFIX, own);
    return own;
  };
  return {
    hook: async (agent: string, event: string, payload: Payload, cwd = ROOT_MARK) => {
      home();
      const given = placed(typeof payload === "string" ? payload : JSON.stringify(payload));
      const { stdout, warning } = await respondToHook(agent, event, given, placed(cwd));
      return [stdout, warning];
    },
    own: (path: string, text: string | null) => {
      const place = join(home(), path);
      requireInside(root + HOME_SUFFIX, place);
      if (text === null) return fs.rmSync(place, { force: true });
      fs.mkdirSync(dirname(place), { recursive: true });
      fs.writeFileSync(place, placed(text));
    },
    owned: () => (fs.existsSync(join(home(), USER_STATE)) ? filesUnder(home(), USER_STATE) : []),
    register: (agent: string) => {
      const adapter = hookAdapter(agent);
      const path = join(root, adapter.file);
      fs.mkdirSync(dirname(path), { recursive: true });
      fs.writeFileSync(path, agentHooksText(adapter, null));
    },
  };
}
