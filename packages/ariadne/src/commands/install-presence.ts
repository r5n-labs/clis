import { color, Exit, FAILURE_EXIT_CODE, type Output, UsageError } from "@r5n/cli-core";
import { sha256Hex } from "../domain/hash";
import { stableLine } from "../domain/json";
import { agentVariable } from "../services/agent-marker";
import { homeDirectory } from "../services/presence/account-home";
import {
  type AgentPermission,
  accountHomeMatch,
  agentPermissionPath,
  PERMISSION_COMMAND,
  PERMISSION_UNDO,
  readAgentPermission,
  removeAgentPermission,
  writeAgentPermission,
} from "../services/presence/agents";
import { confirmPresence } from "../services/presence/confirm";
import { resolvePresence } from "../services/presence/method";
import { confirmAtTerminal, hasTerminals } from "../services/presence/terminal";
import { oneTouchAtATime } from "../services/presence/turn";
import { type PresenceChoice, STORED_METHOD_NAMES, type StoredPresenceMethod } from "../services/presence/types";
import { type DecisionScreen, recordedText, screenText } from "./approve-screen";
import { requireOutsideRun } from "./shared";

type Flags = Readonly<Record<string, unknown>>;
type PermissionReport = {
  agentApprovals: "on" | "off";
  changed: boolean;
  method: StoredPresenceMethod | null;
  path: string;
  setAt: string | null;
};
type ConfirmingChoice = Exclude<PresenceChoice, { method: "terminal" }>;

const PRESENCE_OPTION = "presence";
const KEPT = "agents may still not start 'ari approve'";
const REASON = "let agents on this machine start ari's approval dialog";
const HEADING = "Let agents start the approval dialog";
const AGENTS_MAY =
  "start 'ari approve' and 'ari approve --accept <codes>', never inside 'ari run' and never another form; each decision still needs your touch";
const NO_KEY_PRESS =
  "from now on a key press in a terminal records no approval, answer or accepted contract on this machine, not even yours; it still trusts commands where ari asks for that, as 'ari approve --config --yes' does";
const LIMIT =
  "an agent that gets past ari's shell hook has the rights of your account: it can hide what it is and undo this, or run a program of its own";
const UNDO_KEPT = "the permission stays";

export async function allowAgents(output: Output, flags: Flags): Promise<void> {
  requireAlone(PERMISSION_COMMAND, flags);
  requireOutsideRun(PERMISSION_COMMAND);
  requirePerson(PERMISSION_COMMAND, KEPT);
  requireOwnHome(true);
  const read = readAgentPermission();
  if (read.status === "invalid") throw unreadable(read.reason);
  if (read.status === "valid") {
    output.result(reportOf(read.value, false), renderPermission);
    return;
  }
  if (!hasTerminals()) throw setupNeedsTerminal();
  const choice = await resolvePresence(process.cwd());
  if (choice.method === "terminal") throw noMethod();
  const screen = screenText(setupScreen(choice), { challenge: true, decisions: 1, method: "terminal", signatures: 0 });
  await confirmAtTerminal(screen, KEPT);
  const permission = await oneTouchAtATime(choice.method, () => confirmed(choice), KEPT);
  output.result(reportOf(permission, true), renderPermission);
}

export function disallowAgents(output: Output, flags: Flags): void {
  requireAlone(PERMISSION_UNDO, flags);
  requireOutsideRun(PERMISSION_UNDO);
  requirePerson(PERMISSION_UNDO, UNDO_KEPT);
  requireOwnHome(false);
  output.result(reportOf(null, removeAgentPermission()), renderPermission);
}

async function confirmed(choice: ConfirmingChoice): Promise<AgentPermission> {
  const { method } = choice;
  const publicKey = choice.method === "key" ? choice.setup.publicKey : null;
  await confirmPresence(choice, {
    digest: sha256Hex(stableLine({ allowAgents: { method, publicKey } })),
    kept: KEPT,
    reason: REASON,
    screen: screenText({ question: "", sections: [] }, { challenge: true, decisions: 1, method, signatures: 0 }),
  });
  return writeAgentPermission(method, publicKey);
}

function requireAlone(command: string, flags: Flags): void {
  const others = Object.entries(flags).filter(([name, value]) => name !== PRESENCE_OPTION && value !== undefined);
  if (others.length > 0) throw new UsageError("--presence takes no other option", `Run '${command}' on its own`);
}

function requirePerson(command: string, kept: string): void {
  const variable = agentVariable();
  if (variable === null) return;
  throw new Exit(
    `'${command}' decides what agents may do, and ${variable} shows that an agent started it, so ${kept}`,
    `A person runs '${command}' in a terminal of their own, outside an agent's session`,
    FAILURE_EXIT_CODE,
    { tag: "InstallPresenceForPeople" },
  );
}

function requireOwnHome(knownOnly: boolean): void {
  const match = accountHomeMatch();
  if (match.status === "same" || (match.status === "unknown" && !knownOnly)) return;
  const cause =
    match.status === "unknown"
      ? "the system does not know the home directory of this account"
      : `HOME is ${homeDirectory()}, but this account's home is ${match.account}`;
  throw new Exit(
    `The permission belongs in the home directory of this account, and ${cause}, so nothing changed`,
    "Run the command as the account whose agents it is about, with HOME set to that account's home",
    FAILURE_EXIT_CODE,
    { tag: "InstallPresenceOtherHome" },
  );
}

function setupNeedsTerminal(): Exit {
  return new Exit(
    `'${PERMISSION_COMMAND}' needs a terminal: stdin and stdout must both be terminals`,
    `A person runs '${PERMISSION_COMMAND}' in a terminal`,
    FAILURE_EXIT_CODE,
    { tag: "InstallPresenceNeedsTerminal" },
  );
}

function noMethod(): Exit {
  return new Exit(
    `Agents may start the dialog only where a security key or Touch ID confirms a decision, and neither is ready here, so ${KEPT}`,
    "Set an sk- key as user.signingkey in your global git config, or use a Mac with Touch ID, then run the command again",
    FAILURE_EXIT_CODE,
    { tag: "InstallPresenceUnavailable" },
  );
}

function unreadable(reason: string): Exit {
  return new Exit(reason, `Run '${PERMISSION_UNDO}', then '${PERMISSION_COMMAND}' again`, FAILURE_EXIT_CODE, {
    tag: "AgentPermissionInvalid",
  });
}

function setupScreen(choice: ConfirmingChoice): DecisionScreen {
  const rows = [
    { label: "Agents may", text: AGENTS_MAY },
    { label: "Confirm", text: methodText(choice) },
    { label: "Instead", text: NO_KEY_PRESS },
    { label: "Limit", text: LIMIT },
    { label: "Undo", text: PERMISSION_UNDO },
  ];
  return { question: `${HEADING}?`, sections: [{ heading: HEADING, rows, task: null }] };
}

function methodText(choice: ConfirmingChoice): string {
  const name = `only ${STORED_METHOD_NAMES[choice.method]}`;
  return choice.method === "key" ? `${name}, ${choice.setup.keyType} ${choice.setup.fingerprint}` : name;
}

function reportOf(permission: AgentPermission | null, changed: boolean): PermissionReport {
  return {
    agentApprovals: permission === null ? "off" : "on",
    changed,
    method: permission?.method ?? null,
    path: agentPermissionPath(),
    setAt: permission?.setAt ?? null,
  };
}

function renderPermission({ changed, method, setAt }: PermissionReport): string {
  if (method === null) {
    return changed
      ? recordedText("Agents may no longer start 'ari approve'")
      : color.dim("Agents could not start 'ari approve' before either; nothing changed");
  }
  const done = changed ? "Agents may start 'ari approve' now" : `Agents may start 'ari approve' since ${setAt}`;
  return recordedText(done, [
    `Only ${STORED_METHOD_NAMES[method]} records an approval, an answer or a contract`,
    `To undo: ${PERMISSION_UNDO}`,
  ]);
}
