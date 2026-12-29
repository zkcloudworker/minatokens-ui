import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { FungibleToken } from "@silvana-one/token";
import {
  addCachedAccount,
  Field,
  Mina,
  PrivateKey,
  Provable,
  UInt64,
} from "o1js";
import { buildInTurn, readContract } from "../src/lib/transaction-lock";

describe("requests that build a transaction at the same moment", () => {
  it("are built one after the other, in their order", async () => {
    const log: string[] = [];
    let active = 0;
    const answers = await Promise.all(
      [30, 1, 10].map((ms, i) =>
        buildInTurn(async () => {
          assert.equal(++active, 1);
          log.push(`start ${i}`);
          await sleep(ms);
          log.push(`end ${i}`);
          active--;
          return i;
        })
      )
    );
    assert.deepEqual(answers, [0, 1, 2]);
    assert.deepEqual(log, [0, 1, 2].flatMap((i) => [`start ${i}`, `end ${i}`]));
  });

  it("do not stop the others when one of them fails", async () => {
    const [first, second] = await Promise.allSettled([
      buildInTurn(async () => {
        throw new Error("no such token");
      }),
      buildInTurn(async () => "built"),
    ]);
    assert.equal(first.status, "rejected");
    assert.deepEqual(second, { status: "fulfilled", value: "built" });
  });

  it("wait only for a limited time", async () => {
    const slow = buildInTurn(() => sleep(60, "slow"));
    await assert.rejects(
      buildInTurn(async () => "never", { maxWait: 10 }),
      /server is busy/
    );
    // the next one still waits for the slow one
    let slowIsReady = false;
    slow.then(() => {
      slowIsReady = true;
    });
    assert.equal(await buildInTurn(async () => slowIsReady), true);
  });

  it("go on when a build hangs", async () => {
    const hanging = Promise.withResolvers<void>();
    const first = buildInTurn(() => hanging.promise, { maxBuild: 10 });
    assert.equal(await buildInTurn(async () => "built"), "built");
    hanging.resolve();
    await first;
  });

  it("work with o1js, which refuses two transactions at once", async () => {
    const chain = await Mina.LocalBlockchain({ proofsEnabled: false });
    Mina.setActiveInstance(chain);
    const [sender] = chain.testAccounts;
    const build = () =>
      Mina.transaction({ sender, fee: 1e8 }, async () => {
        await sleep(5);
      });
    const together = await Promise.allSettled([build(), build()]);
    assert.ok(
      together.some(
        (item) =>
          item.status === "rejected" &&
          /within another transaction/.test(String(item.reason))
      )
    );
    await Promise.all([1, 2, 3].map(() => buildInTurn(build)));
  });

  it("work after an error that leaves the transaction of o1js open", async () => {
    const chain = await Mina.LocalBlockchain({ proofsEnabled: false });
    Mina.setActiveInstance(chain);
    const [sender] = chain.testAccounts;
    const build = (fee: number) => () =>
      Mina.transaction({ sender, fee }, async () => {});
    const [wrong, right] = await Promise.allSettled([
      buildInTurn(build(1.5)),
      buildInTurn(build(1e8)),
    ]);
    assert.equal(wrong.status, "rejected");
    assert.equal(right.status, "fulfilled");
  });
});

describe("requests that read accounts while another one builds", () => {
  // Nothing listens on this port, the account comes from the cache of o1js
  const network = Mina.Network("http://127.0.0.1:9/graphql");
  const publicKey = PrivateKey.random().toPublicKey();
  const read = () => ({
    found: Mina.hasAccount(publicKey),
    balance: Mina.hasAccount(publicKey)
      ? Mina.getBalance(publicKey).toString()
      : undefined,
  });
  const expected = { found: true, balance: "5" };
  const start = () => {
    Mina.setActiveInstance(network);
    const appState = [Field(9), ...Array(31).fill(Field(0))];
    addCachedAccount({
      publicKey,
      balance: UInt64.from(5),
      nonce: 0,
      zkapp: { appState },
    } as any);
  };
  const decimals = () =>
    new FungibleToken(publicKey).decimals.get().toNumber();

  it("find them during the build", async () => {
    start();
    const isOpen = Promise.withResolvers<void>();
    const goOn = Promise.withResolvers<void>();
    const build = buildInTurn(() =>
      Mina.transaction({ sender: publicKey, fee: 1e8 }, async () => {
        assert.equal(Mina.currentTransaction.has(), true);
        isOpen.resolve();
        await goOn.promise;
        throw new Error("stopped by the test");
      })
    );
    await isOpen.promise;
    assert.equal(Mina.currentTransaction.has(), false);
    assert.deepEqual(read(), expected);
    goOn.resolve();
    await assert.rejects(build, /stopped by the test/);
    assert.equal(Provable.inCheckedComputation(), false);
    assert.deepEqual(read(), expected);
  });

  it("read the state of a contract during the build", async () => {
    start();
    const isOpen = Promise.withResolvers<void>();
    const goOn = Promise.withResolvers<void>();
    const build = buildInTurn(() =>
      Mina.transaction({ sender: publicKey, fee: 1e8 }, async () => {
        isOpen.resolve();
        await goOn.promise;
        throw new Error("stopped by the test");
      })
    );
    await isOpen.promise;
    assert.throws(decimals, /variable/, "o1js does not need readContract now");
    await assert.rejects(readContract(decimals, { maxWait: 20 }), /busy/);
    const answer = readContract(decimals);
    goOn.resolve();
    await assert.rejects(build, /stopped by the test/);
    assert.equal(await answer, 9);
  });

  it("find them after a build with a wrong fee", async () => {
    start();
    let open = 0;
    await assert.rejects(
      buildInTurn(async () => {
        try {
          return await Mina.transaction(
            { sender: publicKey, fee: 1.5 },
            async () => {}
          );
        } finally {
          open = Mina.currentTransaction.data.length;
        }
      }),
      /Cannot convert 1.5/
    );
    assert.equal(open, 1, "o1js closes its transaction itself now");
    assert.deepEqual(read(), expected);
  });
});
