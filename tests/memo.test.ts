import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { cutMemo, memoError } from "../src/lib/api/utils/memo";

describe("the memo of a transaction", () => {
  it("can have 32 bytes, as in Mina", () => {
    assert.equal(memoError("transfer NFT Midnight Countdown"), undefined);
    assert.equal(memoError("a".repeat(32)), undefined);
    assert.match(memoError("a".repeat(33)) ?? "", /too long/);
    // 17 characters, but 34 bytes
    assert.match(memoError("я".repeat(17)) ?? "", /too long/);
  });
  it("can be left out", () => {
    for (const memo of [undefined, null, ""])
      assert.equal(memoError(memo), undefined);
  });
  it("must be a text", () => {
    for (const memo of [1, {}, ["a"], true])
      assert.equal(memoError(memo), "Invalid memo");
  });
  it("is cut by bytes, not in the middle of a character", () => {
    assert.equal(cutMemo("short"), "short");
    assert.equal(cutMemo("a".repeat(40)), "a".repeat(32));
    assert.equal(cutMemo("я".repeat(40), 30), "я".repeat(15));
    assert.equal(cutMemo(`${"a".repeat(30)}🎆`), "a".repeat(30));
  });
});
