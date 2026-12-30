import { AsyncLocalStorage } from "node:async_hooks";
import { setTimeout as sleep } from "node:timers/promises";
import { Mina, Provable } from "o1js";

/**
 * o1js keeps the transaction that is being built in a global variable. One
 * server process handles several requests, so this has two bad effects:
 * - A second transaction fails with "Cannot start new transaction within
 *   another transaction". Requests that build wait here for their turn.
 * - During a build, Mina.hasAccount() answers "no" to every other request, and
 *   Mina.getAccount() returns an empty account. Therefore each build gets its
 *   own list of open transactions, which the other requests do not see.
 * After some errors o1js leaves its transaction open. It is in the list of the
 * failed build, so it does not disturb the next one.
 */
const MAX_WAIT = 40_000;
const MAX_BUILD = 60_000;
const BUSY = "The server is busy, please try again in a minute";

type OpenTransactions = typeof Mina.currentTransaction.data;

// The site can have several copies of this module in one process, but only one
// copy of o1js, so this state is global too.
const STATE = Symbol.for("minatokens.transaction-lock");
interface LockState {
  queue: Promise<void>;
  open: AsyncLocalStorage<OpenTransactions>;
}
const shared = globalThis as typeof globalThis & { [STATE]?: LockState };

function lockState(): LockState {
  if (shared[STATE]) return shared[STATE];
  const open = new AsyncLocalStorage<OpenTransactions>();
  const outsideOfBuilds: OpenTransactions = [];
  Object.defineProperty(Mina.currentTransaction, "data", {
    get: () => open.getStore() ?? outsideOfBuilds,
  });
  shared[STATE] = { queue: Promise.resolve(), open };
  return shared[STATE];
}

export async function buildInTurn<T>(
  build: () => Promise<T>,
  limits: { maxWait?: number; maxBuild?: number } = {}
): Promise<T> {
  const { maxWait = MAX_WAIT, maxBuild = MAX_BUILD } = limits;
  const state = lockState();
  const previous = state.queue;
  const turn = Promise.withResolvers<void>();
  state.queue = previous.then(() => turn.promise);

  let timer: NodeJS.Timeout | undefined;
  try {
    const waited = Promise.withResolvers<void>();
    timer = setTimeout(() => waited.reject(new Error(BUSY)), maxWait);
    await Promise.race([previous, waited.promise]);
    clearTimeout(timer);

    // A build that hangs must not stop all later requests
    timer = setTimeout(turn.resolve, maxBuild);
    return await state.open.run([], build);
  } finally {
    clearTimeout(timer);
    turn.resolve();
  }
}

/**
 * Reads the state of a contract, for example `contract.price.get()`.
 * In a part of each build, o1js answers all requests of this process with
 * variables that have no value, and toBigInt() or toBase58() fail. So this
 * waits until no build is in that part. `read` must not wait for anything.
 */
export async function readContract<T>(
  read: () => T,
  { maxWait = MAX_WAIT }: { maxWait?: number } = {}
): Promise<T> {
  const end = Date.now() + maxWait;
  while (Provable.inCheckedComputation()) {
    if (Date.now() > end) throw new Error(BUSY);
    await sleep(10);
  }
  return read();
}
