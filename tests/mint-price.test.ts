import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { mintPrices } from "../src/lib/mint-price";

describe("the prices of several mints of a meme token", () => {
  it("follow the curve", () => {
    // the curve starts at 10,000 and rises by 10,000 with 100,000 tokens
    const amounts = [100_000, 50_000, 7, 1];
    const prices = mintPrices(12_000, amounts);
    assert.deepEqual(prices, [12_000, 24_000, 30_000, 30_001]);
    let supply = 0;
    amounts.forEach((amount, i) => {
      assert.ok(prices[i] >= 10_000 + supply / 10);
      supply += amount;
    });
  });

  it("are the same as before for one mint", () => {
    assert.deepEqual(mintPrices(12_345, [500]), [12_345]);
  });
});
