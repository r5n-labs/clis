import { chmodSync, chownSync, lstatSync, rmSync } from "node:fs";
import { createConnection, createServer, type Socket } from "node:net";
import { hasErrorCode } from "@r5n/cli-core";
import { encodeLine, failed, MAX_LINE_BYTES } from "./protocol";

export type LineConnection = { close(): void; readonly id: number; send(value: unknown): void };

export type LineHandlers = {
  closed(connection: LineConnection): void;
  line(connection: LineConnection, text: string): void;
};

export type LineServer = { close(): Promise<void>; readonly path: string };

const SOCKET_MODE = 0o600;
const SOCKET_UMASK = 0o177;
const UNCHANGED = -1;
const MAX_CONNECTIONS = 64;

let nextConnectionId = 1;

export async function listenLines(path: string, owner: number, handlers: LineHandlers): Promise<LineServer> {
  await removeStaleSocket(path);
  const sockets = new Set<Socket>();
  const server = createServer((socket) => {
    sockets.add(socket);
    serveConnection(socket, handlers, () => sockets.delete(socket));
  });
  server.maxConnections = MAX_CONNECTIONS;

  const previous = process.umask(SOCKET_UMASK);
  try {
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(path, () => {
        server.off("error", reject);
        resolve();
      });
    });
  } finally {
    process.umask(previous);
  }
  chownSync(path, owner, UNCHANGED);
  chmodSync(path, SOCKET_MODE);

  return {
    close: async () => {
      for (const socket of sockets) socket.destroy();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      rmSync(path, { force: true });
    },
    path,
  };
}

function serveConnection(socket: Socket, handlers: LineHandlers, forget: () => void): void {
  const connection: LineConnection = {
    close: () => socket.end(),
    id: nextConnectionId++,
    send: (value) => {
      if (!socket.destroyed && socket.writable) socket.write(encodeLine(value));
    },
  };
  let buffer = "";
  let refused = false;
  const refuse = () => {
    refused = true;
    buffer = "";
    socket.end(encodeLine(failed(null, "invalid", `a request line may hold at most ${MAX_LINE_BYTES} bytes`)), () =>
      socket.destroy(),
    );
  };
  socket.setEncoding("utf8");
  socket.on("data", (chunk: string) => {
    if (refused) return;
    buffer += chunk;
    for (let end = buffer.indexOf("\n"); end >= 0; end = buffer.indexOf("\n")) {
      const line = buffer.slice(0, end).trim();
      buffer = buffer.slice(end + 1);
      if (Buffer.byteLength(line) > MAX_LINE_BYTES) return refuse();
      if (line) handlers.line(connection, line);
    }
    if (Buffer.byteLength(buffer) > MAX_LINE_BYTES) refuse();
  });
  socket.on("error", () => socket.destroy());
  socket.on("close", () => {
    forget();
    handlers.closed(connection);
  });
}

async function removeStaleSocket(path: string): Promise<void> {
  try {
    if (!lstatSync(path).isSocket()) throw new Error(`${path} exists and is not a socket; move it aside`);
  } catch (error) {
    if (hasErrorCode(error, "ENOENT")) return;
    throw error;
  }
  if (await answers(path)) throw new Error(`another host daemon answers on ${path}; stop it first`);
  rmSync(path);
}

function answers(path: string): Promise<boolean> {
  return new Promise((resolve) => {
    const probe = createConnection(path);
    probe.once("connect", () => {
      probe.destroy();
      resolve(true);
    });
    probe.once("error", () => resolve(false));
  });
}
