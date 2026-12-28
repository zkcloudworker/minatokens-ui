import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
  getNftIndexName,
  getTokenIndexName,
  searchIndexName,
} from "@/lib/algolia-index";

const NAMES = [
  "NEXT_PUBLIC_CHAIN",
  "ALGOLIA_INDEX_SUFFIX",
  "NFT_ALGOLIA_INDEX_SUFFIX",
] as const;

describe("names of the search indices", () => {
  const saved = NAMES.map((name) => process.env[name]);
  beforeEach(() => {
    process.env.NEXT_PUBLIC_CHAIN = "mina:devnet";
    process.env.ALGOLIA_INDEX_SUFFIX = "-mesa";
    process.env.NFT_ALGOLIA_INDEX_SUFFIX = "-mesa2";
  });
  afterEach(() => {
    for (const [index, name] of NAMES.entries()) {
      const value = saved[index];
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });

  it("have the chain and the suffix of their own setting", () => {
    assert.equal(getTokenIndexName(), "tokens-devnet-mesa");
    assert.equal(getNftIndexName(), "standard-devnet-mesa2");
    process.env.NEXT_PUBLIC_CHAIN = "mina:mainnet";
    assert.equal(getTokenIndexName(), "tokens-mainnet-mesa");
  });

  it("have no suffix without a setting", () => {
    assert.equal(searchIndexName("tokens", undefined), "tokens-devnet");
    assert.equal(searchIndexName("tokens", " "), "tokens-devnet");
  });

  it("refuse a suffix of the wrong form", () => {
    for (const suffix of ["mesa", "-Mesa", "-mesa-", "- mesa", "_mesa"])
      assert.throws(() => searchIndexName("tokens", suffix), /suffix/);
  });
});
