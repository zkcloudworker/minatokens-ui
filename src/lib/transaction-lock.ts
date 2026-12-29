import { Mina } from "o1js";

/**
 * o1js keeps the transaction that is being built in a global variable, so one
 * server process can build only one transaction at a time. Another one fails
 * with "Cannot start new transaction within another transaction".
 * Requests that come at the same moment wait here for their turn.
 * After some errors o1js also leaves its transaction open, for example when it
 * does not know the sender. It is closed here before the next build.
 */
const MAX_WAIT = 40_000;
const MAX_BUILD = 60_000;

// The site can have several copies of this module in one process, but only one
// copy of o1js, so the queue is global too.
const QUEUE = Symbol.for("minatokens.transaction-queue");
const shared = globalThis as typeof globalThis & { [QUEUE]?: Promise<void> };

function closeOpenTransaction(): void {
  while (Mina.currentTransaction.has())
    Mina.currentTransaction.leave(Mina.currentTransaction.id());
}

export async function buildInTurn<T>(
  build: () => Promise<T>,
  limits: { maxWait?: number; maxBuild?: number } = {}
): Promise<T> {
  const { maxWait = MAX_WAIT, maxBuild = MAX_BUILD } = limits;
  const previous = shared[QUEUE] ?? Promise.resolve();
  const turn = Promise.withResolvers<void>();
  shared[QUEUE] = previous.then(() => turn.promise);

  let timer: NodeJS.Timeout | undefined;
  try {
    const waited = Promise.withResolvers<void>();
    timer = setTimeout(
      () =>
        waited.reject(
          new Error("The server is busy, please try again in a minute")
        ),
      maxWait
    );
    await Promise.race([previous, waited.promise]);
    clearTimeout(timer);

    // A build that hangs must not stop all later requests
    timer = setTimeout(turn.resolve, maxBuild);
    closeOpenTransaction();
    return await build();
  } finally {
    clearTimeout(timer);
    turn.resolve();
  }
}
