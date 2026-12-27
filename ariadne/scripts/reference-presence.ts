import fs from "node:fs";
import { dirname, join } from "node:path";
import { requireOwnHome } from "./own-home";
import { checkout, input, inputFile, inputLines, loadSource, plain, type Query } from "./reference-kit";
import { type Act, at, root, text } from "./reference-story";

type Json = Record<string, unknown>;
type Choice = { method: string; pinned?: string | null; requireVerified?: boolean };
type Outcome = { status: string; detail?: string };
type Signer = { sign: (decision: unknown) => Promise<{ entry: { signature: string } }>; summary: string };
type AskedSignature = { flags: number; message: string; namespace: string; seed: string };
type AskedFile = { file: string; text: string };
type Session = { presence: string; keys: string[]; vars: Record<string, string>; screen: string };

const HELPERS = "packages/ariadne/tests/helpers";
const NONCE_BYTE = 7;
const NONCE_BYTES = 32;
const KEPT = "the test kept everything";
const TIME = /\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z/g;
const PARSER = "JSON Parse error: ";
const SAID = "said";
const MODE_BITS = 0o777;
const OCTAL = 8;
const ED25519_PREFIX = "302e020100300506032b657004220420";
const FILES: Record<string, string> = { permission: "agent-approvals.json", preference: "confirm.json" };
const COLUMNS = 200;
const ROWS = 50;
const WAIT_MS = 20_000;
const POLL_MS = 10;
const PROBE = "presence-probe";

const loadHelper = (name: string) => import(join(checkout, HELPERS, name));
const mode = (path: string): string => (fs.lstatSync(path).mode & MODE_BITS).toString(OCTAL);
const withoutTimes = (value: string): string => value.replace(TIME, "<time>");

function unworded(message: string): string {
  const from = message.indexOf(PARSER);
  if (from === -1) return message;
  const end = message.lastIndexOf(", so ");
  return `${message.slice(0, from)}${PARSER}<reason>${end > from ? message.slice(end) : ""}`;
}

const readable = (found: Json): Json =>
  typeof found.reason === "string" ? { ...found, reason: unworded(found.reason) } : found;

async function tagged(run: () => unknown): Promise<unknown> {
  try {
    return await run();
  } catch (error) {
    if (!(error instanceof Error)) throw error;
    const { _tag: refused = "Error", hint = "" } = error as Error & { _tag?: string; hint?: string };
    return { hint: hint ?? "", message: unworded(error.message), refused };
  }
}

export async function standInForPeople(): Promise<void> {
  const { applyTestPresence } = await loadHelper("presence.ts");
  const { PRESENCE_PROVIDERS } = await loadSource("services/presence/providers.ts");
  const { touchIdProvider } = await loadSource("services/presence/touch-id.ts");
  applyTestPresence();
  if (PRESENCE_PROVIDERS.touchId === touchIdProvider) throw new Error("The query would open the real dialog");
}

function fixNonce(): void {
  const live = crypto.getRandomValues.bind(crypto);
  crypto.getRandomValues = ((bytes: Uint8Array) =>
    bytes.length === NONCE_BYTES ? bytes.fill(NONCE_BYTE) : live(bytes as never)) as typeof crypto.getRandomValues;
}

function setTerminals(on: boolean): void {
  for (const stream of [process.stdin, process.stdout]) {
    Object.defineProperty(stream, "isTTY", { configurable: true, value: on });
  }
}

async function capturingErrors(run: () => Promise<unknown>): Promise<unknown> {
  const write = process.stderr.write;
  const chunks: Buffer[] = [];
  process.stderr.write = ((chunk: string | Uint8Array) => {
    chunks.push(Buffer.from(chunk as string));
    return true;
  }) as typeof process.stderr.write;
  try {
    return await run();
  } finally {
    process.stderr.write = write;
    fs.writeFileSync(at(SAID), Buffer.concat(chunks));
  }
}

export async function touchedSigner(place: string, signer: Signer): Promise<Signer> {
  const { resolvePresence } = await loadSource("services/presence/method.ts");
  const { pinnedSigner } = await loadSource("services/presence/pinned-key.ts");
  const { presenceSigner } = await loadSource("services/approvals/presence-signer.ts");
  await standInForPeople();
  const choice: Choice = await resolvePresence(place);
  if (choice.method !== "key") return signer;
  return pinnedSigner(presenceSigner(signer, choice.requireVerified, KEPT), choice.pinned, KEPT);
}

export async function presenceActs(): Promise<Record<string, Act>> {
  const agents = await loadSource("services/presence/agents.ts");
  const challenge = await loadSource("services/presence/challenge.ts");
  const { confirmPresence } = await loadSource("services/presence/confirm.ts");
  const { requirePinnedKeys, resolvePresence } = await loadSource("services/presence/method.ts");
  const { pinnedSigner, securityKeySignatures } = await loadSource("services/presence/pinned-key.ts");
  const { readPresencePreference } = await loadSource("services/presence/preference.ts");
  const { touchIdCommand } = await loadSource("services/presence/touch-id.ts");
  const { oneTouchAtATime, touchLockPath } = await loadSource("services/presence/turn.ts");
  const acts: Record<string, Act> = {
    ask: ([method, ...words]) =>
      capturingErrors(() => {
        const [reason = "", screen = "", kept = ""] = text(words).split(" | ");
        return confirmPresence({ method }, { digest: "", kept, reason, screen });
      }),
    challenge: ([digest]) => challenge.presenceChallenge(digest),
    confirm: ([place = "", digest, ...words]) =>
      capturingErrors(async () => {
        const [reason = "", screen = "", kept = ""] = text(words).split(" | ");
        return confirmPresence(await resolvePresence(at(place)), { digest, kept, reason, screen });
      }),
    evidence: async ([namespace, verified, pinned, file = ""]) => {
      const signature = fs.readFileSync(at(file), "utf8");
      challenge.requireSignaturePresence(signature, namespace, verified === "verified", KEPT);
      const signer = { sign: async () => ({ entry: { signature } }), summary: "" };
      await pinnedSigner(signer, pinned === "-" ? null : fs.readFileSync(at(pinned), "utf8").trim(), KEPT).sign(null);
      return null;
    },
    forbid: () => agents.removeAgentPermission(),
    home: () => agents.accountHomeMatch(),
    keys: (places) => securityKeySignatures(places.map((place) => at(place))),
    may: () => [agents.agentsMayStart(), agents.agentsMayOpenDialog()],
    permission: () => readable(agents.readAgentPermission()),
    permit: ([method, ...key]) => agents.writeAgentPermission(method, key.length === 0 ? null : text(key)),
    pinned: async ([place = "", ...places]) =>
      (await requirePinnedKeys(
        await resolvePresence(at(place)),
        places.map((own) => at(own)),
      )) ?? null,
    preference: () => readable(readPresencePreference()),
    resolve: ([place = ""]) => resolvePresence(at(place)),
    show: ([path = ""]) => {
      if (!fs.existsSync(at(path))) return null;
      const written = fs.readFileSync(at(path), "utf8");
      return path.startsWith(".ari/") ? [written, mode(at(path)), mode(dirname(at(path)))] : [written];
    },
    terminals: ([on]) => setTerminals(on === "on") ?? null,
    "touch-id": ([asked, ...words]) => {
      const { argv, env } = touchIdCommand(asked, text(words));
      return [argv, env];
    },
    turn: async ([outer, inner, ...words]) => {
      const nested = () => oneTouchAtATime(inner, async () => "both", text(words));
      const used = await oneTouchAtATime(outer, inner === "-" ? async () => "one" : nested, text(words));
      return [used, fs.existsSync(touchLockPath())];
    },
  };
  return Object.fromEntries(
    Object.entries(acts).map(([name, act]): [string, Act] => [
      name,
      async (words) => {
        fixNonce();
        const answer = await tagged(async () => {
          await standInForPeople();
          return act(words);
        });
        return JSON.parse(withoutTimes(JSON.stringify(answer)));
      },
    ]),
  );
}

async function session({ keys, presence, screen, vars }: Session): Promise<string> {
  let shown = "";
  const terminal = new Bun.Terminal({
    cols: COLUMNS,
    data: (_terminal, data) => {
      shown += new TextDecoder().decode(data);
    },
    rows: ROWS,
  });
  const command = process.argv.slice(1, process.argv.indexOf(checkout) + 1);
  const env = { ...process.env, ...vars, ARI_TEST_PRESENCE: presence, TERM: "xterm" } as Record<string, string>;
  const child = Bun.spawn([process.execPath, "--no-env-file", "--config=/dev/null", ...command, PROBE, screen], {
    cwd: root,
    env,
    terminal,
  });
  const deadline = Date.now() + WAIT_MS;
  try {
    for (const key of keys) {
      while (!shown.includes(screen.replaceAll("\n", "\r\n")) && child.exitCode === null) {
        if (Date.now() > deadline) throw new Error(`The probe never showed ${screen}: ${shown}`);
        await Bun.sleep(POLL_MS);
      }
      if (child.exitCode === null) terminal.write(key);
    }
    const code = await child.exited;
    await Bun.sleep(POLL_MS);
    return JSON.stringify([code, Bun.stripANSI(shown)]);
  } finally {
    child.kill();
    terminal.close();
  }
}

async function probe(screen: string): Promise<void> {
  const { resolvePresence } = await loadSource("services/presence/method.ts");
  const { confirmPresence } = await loadSource("services/presence/confirm.ts");
  const { oneTouchAtATime } = await loadSource("services/presence/turn.ts");
  requireOwnHome(root);
  await standInForPeople();
  try {
    const request = { digest: "probe", kept: KEPT, reason: "approve a probe", screen };
    const choice = await resolvePresence(root);
    const { method } = await oneTouchAtATime(choice.method, () => confirmPresence(choice, request), KEPT);
    process.stdout.write(`confirmed ${method}\n`);
  } catch (error) {
    const { _tag, exitCode = 0 } = error as Error & { _tag?: string; exitCode?: number };
    if (_tag === undefined) throw error;
    process.stdout.write(`refused ${_tag}\n`);
    process.exit(exitCode);
  }
}

export const presenceQueries: Record<string, Query> = {
  "presence-faults": async () => {
    const faults = await loadSource("services/presence/types.ts");
    const shown = (error: Json) => [error._tag, error.message, error.hint, error.exitCode];
    return [
      faults.presenceUnavailable(null, "a cause"),
      faults.presenceUnavailable("key", "a cause", "it stayed", "a hint"),
      faults.presenceUnavailable("touch-id", "a cause", "it stayed"),
      faults.presenceMissing("a cause"),
      faults.presenceMissing("a cause", "it stayed"),
      faults.notConfirmed("key", "a cause"),
      faults.notConfirmed("touch-id", "a cause", "it stayed"),
      faults.agentTerminal("CLAUDECODE"),
      faults.needsTerminal(),
    ]
      .map((fault) => JSON.stringify(shown(fault)))
      .join("\n");
  },
  "presence-files": async () => {
    const agents = await loadSource("services/presence/agents.ts");
    const { readPresencePreference } = await loadSource("services/presence/preference.ts");
    const read: Record<string, () => Json> = {
      permission: agents.readAgentPermission,
      preference: readPresencePreference,
    };
    requireOwnHome(root);
    fs.mkdirSync(at(".ari"), { recursive: true });
    const lines = (JSON.parse(inputFile(0)) as AskedFile[]).map(({ file, text: written }) => {
      fs.writeFileSync(at(join(".ari", FILES[file] ?? "")), written);
      return JSON.stringify(readable(read[file]?.() ?? {}));
    });
    return plain(lines.join("\n"));
  },
  "presence-outcomes": async () => {
    const { touchIdOutcome } = await loadSource("services/presence/touch-id.ts");
    return inputLines(([stdout, stderr, code]: [string, string, number]) => {
      const { status, detail }: Outcome = touchIdOutcome(stdout, stderr, code);
      return JSON.stringify([status, detail ?? null]);
    });
  },
  [PROBE]: async () => {
    await probe(process.argv.at(-1) ?? "");
    return "";
  },
  "presence-reasons": async () => {
    const { presenceReason } = await loadSource("services/presence/confirm.ts");
    return inputLines((reason: string) => JSON.stringify(Buffer.from(presenceReason(reason)).toString()));
  },
  "presence-sessions": async () => {
    requireOwnHome(root);
    const lines: string[] = [];
    for (const asked of input(0) as Session[]) lines.push(await session(asked));
    return plain(lines.join("\n"));
  },
  "presence-signatures": async () => {
    const { skKeyFromPem, skSignature } = await loadHelper("sk-signature.ts");
    return (input(0) as AskedSignature[])
      .map(({ flags, message, namespace, seed }) => {
        const der = Buffer.from(`${ED25519_PREFIX}${seed}`, "hex").toString("base64");
        const key = skKeyFromPem(`-----BEGIN PRIVATE KEY-----\n${der}\n-----END PRIVATE KEY-----\n`);
        const line = key.publicLine.split(" ").slice(0, 2).join(" ");
        return JSON.stringify([line, skSignature({ flags, key, message, namespace })]);
      })
      .join("\n");
  },
};
