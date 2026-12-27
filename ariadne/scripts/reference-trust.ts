import fs from "node:fs";
import { dirname, join } from "node:path";
import { requireInside, requireOwnHome } from "./own-home";
import { inputFile, loadSource, plain, type Query } from "./reference-kit";
import { answered, filesUnder, TEMPORARY_NAME, withoutReasons } from "./reference-store";

type Subject = { config: unknown; packs: [name: string, text: string][] };
type Story = { lines: string[]; names: string[] };
type Act = (words: string[]) => unknown;

const SystemDate = globalThis.Date;
const HOME = "home";
const CONFIG = ".ari/config.json";
const PACKS = ".ari/packs";
const FIXTURE_DATE = "2026-01-05T10:00:00Z";
const root = fs.realpathSync(process.cwd());
const at = (path: string): string => join(root, path);
const text = (words: string[]): string => words.join(" ").replaceAll("\\n", "\n").replaceAll("<dir>", root);

function setClock(ms: number): void {
  globalThis.Date = new Proxy(SystemDate, {
    construct: (target, args) => Reflect.construct(target, args.length === 0 ? [ms] : args),
    get: (target, key) => (key === "now" ? () => ms : Reflect.get(target, key)),
  });
}

function setVariable(name: string, value: string | undefined): void {
  const { [name]: _before, ...rest } = process.env;
  process.env = value === undefined ? rest : { ...rest, [name]: value };
}

function put(path: string, content: string): void {
  requireInside(root, path);
  fs.mkdirSync(dirname(at(path)), { recursive: true });
  fs.writeFileSync(at(path), content);
}

function shell(script: string): void {
  requireOwnHome(root, { ...process.env, HOME: root });
  const dates = { GIT_AUTHOR_DATE: FIXTURE_DATE, GIT_COMMITTER_DATE: FIXTURE_DATE };
  const env = { ...process.env, ...dates, HOME: root } as Record<string, string>;
  const ran = Bun.spawnSync(["sh", "-euc", script, "sh"], { cwd: root, env, stderr: "inherit" });
  if (ran.exitCode !== 0) throw new Error(`The fixture failed: ${script}`);
}

async function acts(names: string[]): Promise<Record<string, Act>> {
  const { parseConfig } = await loadSource("domain/config.ts");
  const { readConfig } = await loadSource("services/store.ts");
  const record = await loadSource("services/trust/record.ts");
  const repository = await loadSource("services/trust/repository.ts");
  const status = await loadSource("services/trust/status.ts");
  const guard = await loadSource("services/trust/guard.ts");
  const { carryTrust } = await loadSource("services/trust/carry.ts");
  const mode = await loadSource("commands/trust-mode.ts");
  const { sha256Hex } = await loadSource("domain/hash.ts");
  const named = (line: string): string =>
    names.reduce((all, name) => all.replaceAll(sha256Hex(at(name)), `<name of ${name}>`), line);
  const shown: Record<string, unknown> = {};
  const digest = (word: string | undefined, place: string): string | null => {
    if (word === "all") return null;
    return word === "this" ? status.trustStatus(at(place), readConfig(at(place))).sha256 : (word ?? "");
  };
  const now = (place: string) => status.trustStatus(at(place), readConfig(at(place)));
  const context = (place: string) => ({ config: readConfig(at(place)), root: at(place) });
  const recordFile = (place: string): string =>
    join(record.trustDirectory(), `${sha256Hex(record.trustKey(at(place)))}.json`).slice(root.length + 1);
  return {
    add: ([place = "", sha256, trustedAt]) =>
      void repository.addTrustedHash(at(place), { root: at(place), sha256, trustedAt }),
    allowed: ([place = "", ...words]) => guard.isTrusted(context(place), words.join(" ").split(" | ").filter(Boolean)),
    carry: ([place = "", path = "", ...words]) =>
      carryTrust(at(place), () => {
        put(path, text(words));
        return "made";
      }),
    "carry-fails": ([place = "", path = "", ...words]) =>
      carryTrust(at(place), () => {
        put(path, text(words));
        throw new Error("the edit failed");
      }),
    clock: ([ms]) => setClock(Number(ms)),
    environment: ([value]) => setVariable(status.TRUST_ENVIRONMENT_VARIABLE, value),
    files: () => (fs.existsSync(at(HOME)) ? filesUnder(root, HOME).map(named).sort() : []),
    forget: ([place = "", sha256]) => repository.removeTrustedHashes(at(place), sha256 === "all" ? null : sha256),
    grant: ([place = ""]) => status.grantTrust(at(place), readConfig(at(place)), now(place)),
    "grant-shown": ([place = ""]) => status.grantTrust(at(place), readConfig(at(place)), shown[place]),
    hashes: ([place = ""]) => repository.trustedHashes(at(place)),
    home: ([path = ""]) => setVariable("HOME", `${root}/${path}`),
    legacy: ([place = ""]) => record.readTrustRecord(at(place)),
    "legacy-remove": ([place = ""]) => record.removeTrustRecord(at(place)),
    "legacy-text": ([place = "", ...words]) => put(recordFile(place), text(words)),
    "legacy-write": ([place = "", sha256]) => record.writeTrustRecord(at(place), sha256),
    link: ([target = "", path = ""]) => fs.symlinkSync(target, at(path)),
    put: ([path = "", ...words]) => put(path, text(words)),
    record: ([place = "", ...words]) =>
      put(repository.repositoryRecordPath(at(place)).slice(root.length + 1), text(words)),
    remove: ([path = ""]) => {
      requireInside(root, path);
      fs.rmSync(at(path), { force: true, recursive: true });
    },
    report: async ([place = "", yes]) => {
      const { failed, render, report } = await mode.showOrGrantTrust(at(place), { json: true, yes: yes === "yes" });
      return { document: JSON.stringify(report), failed, text: render(report) };
    },
    require: ([place = "", ...words]) => guard.requireTrustedConfig(context(place), words.join(" ")),
    revoke: ([place = ""]) => {
      const report = mode.revokeTrust(at(place));
      return { document: JSON.stringify(report), text: mode.renderRevoke(report) };
    },
    sh: (words) => shell(words.join(" ")),
    show: ([place = ""]) => {
      shown[place] = now(place);
    },
    status: ([place = ""]) => now(place),
    "status-of": ([place = "", ...words]) => status.trustStatus(at(place), parseConfig(JSON.parse(text(words)))),
    withdraw: ([place = "", word]) => status.withdrawTrust(at(place), digest(word, place)),
  };
}

async function requireOwnStore(): Promise<void> {
  requireOwnHome(root);
  const { trustDirectory } = await loadSource("services/trust/record.ts");
  if (!trustDirectory().startsWith(`${root}/`)) throw new Error("A story must not reach the trust of a real user");
}

export const trustQueries: Record<string, Query> = {
  "trust-records": async () => {
    setVariable("HOME", at(HOME));
    await requireOwnStore();
    const known = await acts([]);
    const lines: string[] = [];
    for (const record of JSON.parse(inputFile(0)) as string[]) {
      known["legacy-text"]?.(["main", record]);
      known.record?.(["main", record]);
      lines.push(
        await answered(async () => [
          await known.legacy?.(["main"]),
          await known.hashes?.(["main"]),
          await known.forget?.(["main", "1"]),
          await known.hashes?.(["main"]),
        ]),
      );
    }
    return plain(lines.join("\n"));
  },
  "trust-story": async () => {
    const { sha256Hex } = await loadSource("domain/hash.ts");
    const { lines, names } = JSON.parse(inputFile(0)) as Story;
    const known = await acts(names);
    setVariable("HOME", at(HOME));
    const told: string[] = [];
    for (const line of lines) {
      const [name = "", ...words] = line.split(" ");
      const act = known[name];
      if (!act) throw new Error(`No operation ${name}`);
      await requireOwnStore();
      told.push(line, withoutReasons(await answered(() => act(words))));
    }
    const named = names.reduce(
      (all, name) => all.replaceAll(sha256Hex(at(name)), `<name of ${name}>`),
      told.join("\n"),
    );
    return plain(named).replaceAll(TEMPORARY_NAME, "/<temporary>");
  },
  "trust-subjects": async () => {
    const { parseConfig } = await loadSource("domain/config.ts");
    const { commandLines } = await loadSource("services/trust/guard.ts");
    const { trustSubject } = await loadSource("services/trust/subject.ts");
    const lines: string[] = [];
    for (const { config, packs } of JSON.parse(inputFile(0)) as Subject[]) {
      fs.rmSync(at(PACKS), { force: true, recursive: true });
      put(CONFIG, "{}");
      for (const [name, pack] of packs) put(`${PACKS}/${name}.yaml`, pack);
      const told = await answered(() => {
        const subject = trustSubject(root, parseConfig(config));
        return { ...subject, lines: commandLines(subject.commands) };
      });
      lines.push(withoutReasons(told));
    }
    return plain(lines.join("\n"));
  },
};
