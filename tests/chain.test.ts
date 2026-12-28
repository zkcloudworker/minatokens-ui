import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { afterEach, describe, it } from "node:test";
import { blockberryUrl } from "../src/lib/blockberry";
import {
  convertToPrismaChain,
  getAlgoliaChain,
  getChain,
  getPrismaChainName,
} from "../src/lib/chain";

const initialChain = process.env.NEXT_PUBLIC_CHAIN;
afterEach(() => {
  if (initialChain === undefined) delete process.env.NEXT_PUBLIC_CHAIN;
  else process.env.NEXT_PUBLIC_CHAIN = initialChain;
});

describe("chain", () => {
  for (const [chain, short, prisma] of [
    ["mina:devnet", "devnet", "mina_devnet"],
    ["mina:mainnet", "mainnet", "mina_mainnet"],
  ] as const)
    it(`uses the right names for ${chain}`, () => {
      process.env.NEXT_PUBLIC_CHAIN = chain;
      assert.equal(getChain(), chain);
      assert.equal(getAlgoliaChain(), short);
      assert.equal(getPrismaChainName(), prisma);
      assert.equal(
        blockberryUrl("zkapps/txs/5J"),
        `https://api.blockberry.one/mina-${short}/v1/zkapps/txs/5J`
      );
    });

  for (const chain of ["mina:testnet", "zeko:testnet", "devnet", ""])
    it(`refuses the chain "${chain}"`, () => {
      process.env.NEXT_PUBLIC_CHAIN = chain;
      assert.throws(() => getChain(), /must be mina:devnet or mina:mainnet/);
    });

  it("converts only supported chains for the database", () => {
    assert.equal(convertToPrismaChain("mina:devnet"), "mina_devnet");
    assert.equal(convertToPrismaChain("mina_mainnet"), "mina_mainnet");
    assert.equal(convertToPrismaChain("zeko:testnet"), undefined);
    assert.equal(convertToPrismaChain(undefined), undefined);
  });

  it("builds Blockberry addresses only in one place", () => {
    const files = readdirSync("src", { recursive: true, encoding: "utf8" })
      .filter((file) => /\.(ts|tsx|js|jsx)$/.test(file))
      .filter((file) =>
        readFileSync(`src/${file}`, "utf8").includes("api.blockberry.one")
      );
    assert.deepEqual(files, ["lib/blockberry.ts"]);
  });
});
