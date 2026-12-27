import fs from "node:fs";
import { dirname, join } from "node:path";
import { requireInside, requireOwnHome } from "./own-home";
import { inputFile, loadSource, outcome, plain, type Query } from "./reference-kit";
import { answered, withoutReasons } from "./reference-store";

type Json = Record<string, unknown>;
type Entry = Json & { signature: string };
type TaskJson = Json & { approvals: Json[]; history: Json[]; signatures?: Entry[] };
type Asked = { prior: TaskJson; record: TaskJson; signer: string };
type Change = (record: TaskJson) => TaskJson;
type Act = (words: string[]) => unknown;

const KINDS = ["stage", "answer", "contract"];
const FIXTURE_DATE = "2026-01-05T10:00:00Z";
const HEX_PER_COMMIT = 40;
const HEX_PER_HASH = 64;
const BEYOND_COUNTS = 2 ** 64;
const FROZEN = {
  contractHash: "c".repeat(HEX_PER_HASH),
  gatesHash: "7".repeat(HEX_PER_HASH),
  lockHashes: { "src/a.lock": "1".repeat(HEX_PER_HASH) },
  stageTestHashes: { "src/a.test.ts": "2".repeat(HEX_PER_HASH) },
};
const REVIEWED = {
  artifactHashes: { ".ari/designs/one.md": "5".repeat(HEX_PER_HASH) },
  by: "Ada",
  treeHash: "4".repeat(HEX_PER_COMMIT),
};
const TEMPORARY = /ari-(sign|verify)-[^/\s">]+/g;
const LOG = "keygen.log";
const root = fs.realpathSync(process.cwd());
const at = (path = ""): string => join(root, path);
const searchPath = process.env.PATH ?? "";
const text = (words: string[]): string =>
  words.join(" ").replaceAll("\\n", "\n").replaceAll("<dir>", root).replaceAll("<path>", searchPath);

function put(path: string, content: string): void {
  requireInside(root, path);
  fs.mkdirSync(dirname(at(path)), { recursive: true });
  fs.writeFileSync(at(path), content);
}

function setVariable(name: string, value: string | undefined): void {
  const { [name]: _before, ...rest } = process.env;
  process.env = value === undefined ? rest : { ...rest, [name]: value };
}

function shell(script: string): void {
  const dates = { GIT_AUTHOR_DATE: FIXTURE_DATE, GIT_COMMITTER_DATE: FIXTURE_DATE };
  const env = { ...process.env, ...dates } as Record<string, string>;
  const ran = Bun.spawnSync(["sh", "-euc", script, "sh"], { cwd: root, env, stderr: "inherit" });
  if (ran.exitCode !== 0) throw new Error(`The fixture failed: ${script}`);
}

function replaced(path: string, words: string[]): void {
  const [from = "", to = ""] = text(words).split(" => ");
  const before = fs.readFileSync(at(path), "utf8");
  if (!before.includes(from)) throw new Error(`${path} does not hold ${from}`);
  fs.writeFileSync(
    at(path),
    before.replace(from, () => to),
  );
}

async function acts(): Promise<Record<string, Act>> {
  const { contractAt, incarnationOf, recordAt, recordVersions, sameIncarnation } = await loadSource(
    "services/verify/record-history.ts",
  );
  const { countedApprovals, requireSignedDecisions } = await loadSource("services/decisions/local-check.ts");
  const { decisionPolicy } = await loadSource("services/decisions/policy.ts");
  const { decisionSigner, sealDecision, signedDecision } = await loadSource("services/decisions/recording.ts");
  const { readConfig, readRecord, writeRecord } = await loadSource("services/store.ts");
  const { runGit } = await loadSource("services/repo.ts");
  const { sha256Hex } = await loadSource("domain/hash.ts");
  const { signersAt, workingSigners } = await loadSource("services/decisions/allowed-signers.ts");
  const { signingSetup } = await loadSource("services/decisions/git-signing.ts");
  const { signMessage } = await loadSource("services/decisions/sign.ts");
  const { stableStringify } = await loadSource("domain/json.ts");
  const { verifyMessage, verifySignature } = await loadSource("services/decisions/verify-signature.ts");
  const steps = await loadSource("domain/record.ts");
  const local = (place = "", id = "") => ({
    config: readConfig(at(place)),
    record: readRecord(at(place), id) as TaskJson,
    root: at(place),
  });
  const shown = (record: TaskJson | null) =>
    record && [record.status, incarnationOf(record), record.history.length, sha256Hex(stableStringify(record))];
  const fresh: Record<string, Change> = {
    moved: (record) => ({ ...record, base: "b".repeat(HEX_PER_COMMIT) }),
    noted: (record) => steps.addNote(record, "meanwhile", FIXTURE_DATE),
  };
  const decide = async (kind: string, [place = "", id = "", , how = ""]: string[], apply: Change) => {
    const { config, record, root: checkout } = local(place, id);
    if (how === "forged") return void writeRecord(checkout, apply(record));
    const signer = how === "alone" ? null : await decisionSigner(checkout, id);
    const signed = await signedDecision({ apply, config, kind, record, root: checkout, signer });
    const sealed = sealDecision(fresh[how]?.(record) ?? record, signed, { apply, kind });
    writeRecord(checkout, sealed);
    return { count: sealed.signatures?.length ?? null, signed, summary: signer?.summary ?? null };
  };
  return {
    answer: (words) => decide("answer", words, (record) => steps.resolve(record, text(words.slice(4)), words[2] ?? "")),
    approve: (words) =>
      decide("stage", words, (record) => steps.approve(record, { ...REVIEWED, stage: words[4] }, words[2])),
    block: ([place = "", id = "", when, ...words]) =>
      writeRecord(at(place), steps.block(local(place, id).record, text(words), when)),
    contract: (words) => {
      const [, , when, , hash = "", base = "", ...reason] = words;
      const moved = base === "-" ? null : base.repeat(HEX_PER_COMMIT);
      const contractHash = hash.repeat(HEX_PER_HASH);
      const amendment = { ...FROZEN, base: moved, contractHash, reason: text(reason), stage: null };
      return decide("contract", words, (record) => steps.amend(record, amendment, when));
    },
    "contract-at": async ([place, rev, id]) => {
      const found = await contractAt(at(place), rev, id, readConfig(at(place)));
      return found && [sha256Hex(found.text), found.contract?.title ?? null];
    },
    counted: async ([place, id, when]) => {
      const task = local(place, id);
      const asked = task.record.approvals.map((approval) =>
        when === undefined ? approval : { ...approval, at: when },
      );
      return (await countedApprovals(task, asked))?.map(({ at: approved, stage }: Json) => [approved, stage]) ?? null;
    },
    left: () => fs.readdirSync(root).filter((name) => name.startsWith("ari-")),
    log: () => {
      const said = fs.existsSync(at(LOG)) ? fs.readFileSync(at(LOG), "utf8").split("\n") : [];
      fs.rmSync(at(LOG), { force: true });
      return said;
    },
    message: ([label, time, namespace, principal, ...words]) =>
      verifyMessage({
        allowedSigners: workingSigners(at("main")),
        message: "hello\n",
        namespace,
        principal: text([principal ?? ""]),
        signature: text(words),
        signersLabel: label,
        time: time === "-" ? null : time,
      }),
    policy: async ([place = "", id]) => {
      const { config, record, root: checkout } = local(place, id);
      return decisionPolicy(checkout, config, record);
    },
    put: ([path = "", ...words]) => put(path, text(words)),
    "record-at": async ([place, rev, id]) => shown(await recordAt(at(place), rev, id)),
    remove: ([path = ""]) => {
      requireInside(root, path);
      fs.rmSync(at(path), { force: true, recursive: true });
    },
    replace: ([path = "", ...words]) => replaced(path, words),
    required: ([place, id]) => requireSignedDecisions(local(place, id)),
    same: async ([place, rev, id]) => sameIncarnation(await recordAt(at(place), rev, id), local(place, id).record),
    setup: async ([place]) => signingSetup(at(place)),
    sh: (words) => shell(words.join(" ")),
    "sign-message": async ([place, namespace, subject, ...words]) =>
      signMessage((await signingSetup(at(place))).setup, namespace, text(words), subject),
    signers: ([place]) => workingSigners(at(place)),
    "signers-at": ([place, rev]) => signersAt(at(place), rev),
    task: async ([place = "", id, when, rev]) => {
      const base = (await runGit(at(place), ["rev-parse", rev])).stdout.trim();
      writeRecord(at(place), steps.start(steps.markReady(steps.newRecord(id, when), when), base, FROZEN, when));
    },
    variable: ([name = "", ...words]) => setVariable(name, words.length === 0 ? undefined : text(words)),
    verify: ([place, id, index, when, ...words]) => {
      const { record } = local(place, id);
      const query = { allowedSigners: workingSigners(at(place)), entry: record.signatures?.[Number(index)] };
      return verifySignature({ ...query, where: words.join(" "), ...(when === "-" ? {} : { at: when }) });
    },
    versions: async ([place, id, head]) =>
      (await recordVersions(at(place), id, head)).map((version: { commit: string; record: TaskJson }) => [
        version.commit,
        ...(shown(version.record) ?? []),
      ]),
  };
}

export const signingQueries: Record<string, Query> = {
  "decision-records": async () => {
    const payload = await loadSource("services/decisions/payload.ts");
    const backing = await loadSource("services/decisions/backing.ts");
    const verify = async ({ signature }: Entry) => ({ ok: signature === "good", reason: signature });
    const lines: string[] = [];
    for (const { prior, record, signer } of JSON.parse(inputFile(0)) as Asked[]) {
      const { approvals, history, signatures = [] } = record;
      const inForce = payload.inForceOf(record);
      const payloads = KINDS.map((kind) => outcome(() => payload.decisionPayload(record, kind, signer, prior)));
      const entries = signatures.map((entry) => [
        payload.payloadIndex(entry) >= BEYOND_COUNTS ? "beyond" : payload.payloadIndex(entry),
        payload.priorInForce(entry),
        payload.matchProblems(entry, record),
        payload.matchProblems(entry, record, { inForce }),
        ...approvals.map((approval) => payload.matchProblems(entry, record, { approval, inForce: null })),
      ]);
      const seen: unknown[] = [];
      const judged = await backing.judgedDecisions(record, ({ index, kind }: Json, given: unknown) => {
        seen.push(given);
        return backing.backingOf(record, index, kind, verify, { inForce: given });
      });
      const told = judged.map(({ backing: own, event, index, kind }: Json & { backing: Json; event: Json }) => [
        index,
        kind,
        event.at,
        signatures.indexOf(own.entry as Entry),
        own.problem && backing.backingReason(own.problem),
      ]);
      const places = approvals.map((approval) => backing.approvalIndex(record, approval));
      const amended = [0, 1, 2, history.length, history.length + 1].map((end) =>
        backing.lastAmendedBefore(history, end),
      );
      lines.push(JSON.stringify([payloads, entries, seen, told, places, amended, payload.startIndex(history)]));
    }
    return lines.join("\n");
  },
  "decision-story": async () => {
    const known = await acts();
    const told: string[] = [];
    for (const line of JSON.parse(inputFile(0)) as string[]) {
      const [name = "", ...words] = line.split(" ");
      const act = known[name];
      if (!act) throw new Error(`No operation ${name}`);
      requireOwnHome(root);
      told.push(line, withoutReasons(await answered(() => act(words))));
    }
    return plain(told.join("\n")).replaceAll(TEMPORARY, "ari-$1-<random>");
  },
};
