import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  checkTokenAmounts,
  defaultMemo,
  removeCalculatedLimits,
  requiredMina,
  setSender,
} from "../src/lib/api/utils/token-params";

describe("the amounts of a transaction", () => {
  it("needs a price to buy, sell and redeem", () => {
    for (const txType of [
      "token:offer:buy",
      "token:bid:sell",
      "token:redeem",
    ] as const) {
      assert.match(
        checkTokenAmounts(txType, { amount: 1 }) ?? "",
        /Price is required/
      );
      assert.equal(checkTokenAmounts(txType, { amount: 1, price: 2 }), undefined);
    }
  });
  it("does not need a price to mint, transfer or withdraw", () => {
    for (const txType of [
      "token:mint",
      "token:transfer",
      "token:bid:withdraw",
    ] as const)
      assert.equal(checkTokenAmounts(txType, { amount: 1 }), undefined);
  });
  it("accepts only positive integers", () => {
    for (const amount of [0, -1, 1.5, Number.NaN, "1", undefined, null, 2 ** 64])
      assert.match(
        checkTokenAmounts("token:transfer", { amount }) ?? "",
        /Invalid amount/
      );
    assert.equal(
      checkTokenAmounts("token:mint", { amount: 1, price: 0.5 }),
      "Invalid price"
    );
  });
  it("checks the slippage", () => {
    const redeem = { amount: 1, price: 1 };
    assert.equal(
      checkTokenAmounts("token:redeem", { ...redeem, slippage: 5 }),
      undefined
    );
    for (const slippage of [-1, 1000, 0.5, "5", null])
      assert.match(
        checkTokenAmounts("token:redeem", { ...redeem, slippage }) ?? "",
        /Invalid slippage/
      );
  });
  it("does not need amounts to change a whitelist", () => {
    assert.equal(checkTokenAmounts("token:admin:whitelist", {}), undefined);
  });
});

it("removes the limits that only the server may calculate", () => {
  const params = { amount: 1, minSupply: "1", minReserve: "2", maxSupply: "3" };
  removeCalculatedLimits(params);
  assert.deepEqual(params, { amount: 1 });
});

it("shortens the memo to 30 characters", () => {
  assert.equal(defaultMemo("airdrop", 1.5, "TEST"), "airdrop 1.5 TEST");
  assert.equal(defaultMemo("airdrop", 1.2345678912345678e20, "TEST"), "airdrop TEST");
  assert.equal(defaultMemo("a".repeat(40), 1, "TEST").length, 30);
});

it("counts the fees also when the receiver has a new account", () => {
  const fees = { provingFee: 100_000_000, fee: 200_000_000 };
  assert.equal(requiredMina({ ...fees, newAccounts: 0 }), 0.3);
  assert.equal(requiredMina({ ...fees, newAccounts: 1 }), 1.3);
});

describe("the sender of a transaction of the site", () => {
  const sent = (txType: string) => {
    const params = { txType, sender: "admin", amount: 1 };
    setSender(params, { sender: "user", nonce: 7 });
    return params;
  };
  it("burns the tokens of the user who signs", () => {
    assert.deepEqual(sent("token:burn"), {
      txType: "token:burn",
      sender: "user",
      nonce: 7,
      from: "user",
      amount: 1,
    });
  });
  it("adds no other address to the other transactions", () => {
    for (const txType of ["token:transfer", "token:redeem", "token:mint"])
      assert.deepEqual(sent(txType), { txType, sender: "user", nonce: 7, amount: 1 });
  });
});
