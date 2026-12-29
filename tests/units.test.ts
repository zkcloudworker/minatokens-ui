import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  formatAmount,
  fromChainPrice,
  fromUnits,
  toChainPrice,
  toUnits,
} from "../src/lib/units";

describe("toUnits", () => {
  it("has no rounding errors", () => {
    assert.equal(toUnits(0.29, 9), 290_000_000);
    assert.equal(toUnits("0.29", 9), 290_000_000);
    assert.equal(toUnits(1.1, 9), 1_100_000_000);
    for (let i = 1; i < 10_000; i++)
      assert.equal(toUnits(i / 10_000, 9), i * 100_000);
  });
  it("uses the decimals of the token", () => {
    assert.equal(toUnits(1.5, 0), 1);
    assert.equal(toUnits(1.5, 6), 1_500_000);
    assert.equal(toUnits("12", 18), 12e18);
  });
  it("cuts off the digits that the token does not have", () => {
    assert.equal(toUnits("0.1234567899", 9), 123_456_789);
    assert.equal(toUnits("0.0000000009", 9), 0);
  });
  it("reads very small and very big numbers", () => {
    assert.equal(toUnits(1e-7, 9), 100);
    assert.equal(toUnits(2.5e-7, 9), 250);
    assert.equal(toUnits(1e21, 0), 1e21);
  });
  it("is 0 for an empty field and refuses anything that is not a number", () => {
    assert.equal(toUnits("", 9), 0);
    assert.equal(toUnits(undefined, 9), 0);
    for (const bad of ["-1", "1,5", "abc", ".", "0x10", Number.NaN, Infinity])
      assert.throws(() => toUnits(bad, 9), /Invalid number/);
  });
});

describe("formatAmount", () => {
  it("shows all digits, so that people confirm the real amount", () => {
    assert.equal(formatAmount(12_345), "12,345");
    assert.equal(formatAmount(1_023_300), "1,023,300");
    assert.equal(formatAmount(1234.567891234), "1,234.567891234");
    assert.equal(formatAmount(0.0123456), "0.0123456");
  });
  it("hides the errors of a multiplication", () => {
    assert.equal(formatAmount(0.1 * 3), "0.3");
    assert.equal(formatAmount(12_345 * 0.01), "123.45");
  });
  it("shows nothing for an unknown number, and very small prices", () => {
    assert.equal(formatAmount(undefined), "-");
    assert.equal(formatAmount(0), "0");
    assert.equal(formatAmount(2.5e-12), "0.0000000000025");
  });
});

describe("the price of a token", () => {
  it("is in nanomina for 10 ** 9 of the smallest units", () => {
    assert.equal(toChainPrice(1.5, 9), 1_500_000_000);
    // 1 whole token with 6 decimals is 10 ** 6 units, it costs price * 10 ** 6 / 10 ** 9
    const price = toChainPrice(2, 6);
    assert.equal((price * toUnits(1, 6)) / 1_000_000_000, toUnits(2, 9));
    assert.equal(toChainPrice(2, 18), 2);
  });
  it("is the same after both conversions", () => {
    for (const decimals of [0, 6, 9, 12])
      assert.equal(fromChainPrice(toChainPrice(0.25, decimals), decimals), 0.25);
  });
  it("shows amounts from the database", () => {
    assert.equal(fromUnits(1_500_000_000n, 9), 1.5);
    assert.equal(fromUnits("250", 2), 2.5);
  });
});
