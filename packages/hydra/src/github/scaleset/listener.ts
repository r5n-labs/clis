import type { ScaleSetSession } from "./session";
import type { ScaleSetMessage } from "./types";

export type ListenerSession = Pick<ScaleSetSession, "deleteMessage" | "getMessage" | "statistics">;

export type ScaleHandler = (message: ScaleSetMessage | undefined, signal: AbortSignal) => Promise<void>;

export type ListenerOptions = {
  capacity: () => number;
  handle: ScaleHandler;
  session: ListenerSession;
  signal: AbortSignal;
};

export const INITIAL_MESSAGE_ID = -1;

export async function runScaleSetListener({ capacity, handle, session, signal }: ListenerOptions): Promise<void> {
  await handle(
    {
      id: INITIAL_MESSAGE_ID,
      jobsAssigned: [],
      jobsAvailable: [],
      jobsCompleted: [],
      jobsStarted: [],
      statistics: session.statistics(),
    },
    signal,
  );

  let lastMessageId = 0;
  while (!signal.aborted) {
    let message: ScaleSetMessage | undefined;
    try {
      message = await session.getMessage(lastMessageId, capacity(), signal);
    } catch (error) {
      if (signal.aborted) return;
      throw error;
    }

    await handle(message, signal);
    if (!message) continue;
    lastMessageId = message.id;
    await session.deleteMessage(message.id);
  }
}
