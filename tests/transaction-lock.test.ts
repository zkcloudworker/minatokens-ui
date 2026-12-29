import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { Mina } from "o1js";
import { buildInTurn } from "../src/lib/transaction-lock";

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
