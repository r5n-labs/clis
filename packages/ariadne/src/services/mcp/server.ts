import { version } from "../../../package.json";
import { repositoryRoot } from "../repo";
import { createMcpServer, type McpReply, type McpServer } from "./protocol";
import { MCP_TOOLS } from "./tools";

export type StdioStreams = { input: ReadableStream<Uint8Array>; write(line: string): void; cwd: string };

const LINE_BREAK = "\n";
const CARRIAGE_RETURN = /\r$/;
const SERVER_INFO = { name: "ari", title: "Ariadne", version };
const INSTRUCTIONS = [
  "Ariadne tracks this repository's work as tasks with contracts and gates that it evaluates itself.",
  "Loop: call ari_next and follow its action, change only files inside the active task's scope, call ari_check, then ari_done until it passes.",
  "Save the plan with ari_snapshot before a risky change and read it back with ari_snapshot_show after a reset.",
  "Ask a human with ari_block when stuck. Approving a stage, amending a contract, answering a blocked task and restoring a snapshot are for humans only (ari approve, ari amend, ari resolve, ari snapshot restore).",
].join(" ");

export function ariMcpServer(cwd: string): McpServer {
  return createMcpServer({
    info: SERVER_INFO,
    instructions: INSTRUCTIONS,
    root: () => repositoryRoot(cwd),
    tools: MCP_TOOLS,
  });
}

export async function serveStdio(streams: StdioStreams): Promise<void> {
  const server = ariMcpServer(streams.cwd);
  const send = (message: object | null): void => {
    if (message !== null) streams.write(`${JSON.stringify(message)}${LINE_BREAK}`);
  };
  let queue: Promise<void> = Promise.resolve();
  const dispatch = (reply: McpReply): void => {
    if (reply.kind === "now") send(reply.message);
    else queue = queue.then(async () => send(await reply.run()));
  };
  const decoder = new TextDecoder();
  let buffer = "";
  for await (const chunk of streams.input) {
    buffer += decoder.decode(chunk, { stream: true });
    const lines = buffer.split(LINE_BREAK);
    buffer = lines.pop() ?? "";
    for (const line of lines) receiveLine(server, line, dispatch);
  }
  receiveLine(server, buffer + decoder.decode(), dispatch);
  await queue;
}

function receiveLine(server: McpServer, line: string, dispatch: (reply: McpReply) => void): void {
  const text = line.replace(CARRIAGE_RETURN, "");
  if (text.trim().length > 0) dispatch(server.receive(text));
}
