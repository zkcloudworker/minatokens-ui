import assert from "node:assert/strict";
import { describe, it } from "node:test";
import Client from "mina-signer";
import { CMS_DELETE_ACTION, checkCmsSignature } from "../src/lib/cms-signature";

const NOW = 1_800_000_000_000;
const HOUR = 60 * 60 * 1000;
const user = new Client({ network: "testnet" }).genKeys();
const other = new Client({ network: "testnet" }).genKeys();

function sign(params: {
  network?: "mainnet" | "testnet";
  expiry?: number;
  data?: object;
  change?: object;
}): string {
  const { network = "testnet", expiry = NOW + HOUR, change } = params;
  const data = JSON.stringify(
    params.data ?? { collectionAddress: "B62collection", expiry }
  );
  const { signature } = new Client({ network }).signMessage(
    data,
    user.privateKey
  );
  return JSON.stringify({
    data,
    ...signature,
    expiry,
    publicKey: user.publicKey,
    ...change,
  });
}
const check = (signature: unknown, chain: "mainnet" | "devnet" = "devnet") =>
  checkCmsSignature({ signature, chain: `mina:${chain}`, now: NOW });

describe("checkCmsSignature", () => {
  it("returns who signed what", () => {
    assert.deepEqual(check(sign({})), {
      ok: true,
      publicKey: user.publicKey,
      data: { collectionAddress: "B62collection", expiry: NOW + HOUR },
    });
  });

  it("accepts a signature only on the network where Auro made it", () => {
    assert.equal(check(sign({ network: "mainnet" }), "mainnet").ok, true);
    assert.equal(check(sign({ network: "testnet" }), "mainnet").ok, false);
    assert.equal(check(sign({ network: "mainnet" }), "devnet").ok, false);
  });

  it("refuses the address of somebody else", () => {
    const signature = sign({ change: { publicKey: other.publicKey } });
    assert.deepEqual(check(signature), { ok: false, error: "Invalid signature" });
  });

  it("refuses changed data", () => {
    const data = JSON.stringify({ collectionAddress: "B62x", expiry: NOW + HOUR });
    assert.deepEqual(check(sign({ change: { data } })), {
      ok: false,
      error: "Invalid signature",
    });
  });

  it("accepts a signature only for the action it was made for", () => {
    const expiry = NOW + HOUR;
    const data = { collectionAddress: "B62collection", id: 7, expiry };
    const toDelete = sign({ data: { ...data, action: CMS_DELETE_ACTION } });
    const checkDelete = (signature: string) =>
      checkCmsSignature({
        signature,
        chain: "mina:devnet",
        action: CMS_DELETE_ACTION,
        now: NOW,
      });
    const refused = {
      ok: false,
      error: "The signature was made for another action",
    };
    assert.equal(checkDelete(toDelete).ok, true);
    assert.deepEqual(check(toDelete), refused);
    assert.deepEqual(checkDelete(sign({ data })), refused);
    assert.deepEqual(
      checkDelete(sign({ data: { ...data, action: "cms:other" } })),
      refused
    );
  });

  for (const [name, signature, error] of [
    ["an old signature", sign({ expiry: NOW - 1 }), "Signature expired"],
    [
      "a signature for more than a day",
      sign({ expiry: NOW + 25 * HOUR }),
      "The signature must expire within 24 hours",
    ],
    [
      "an expiry that was not signed",
      sign({ change: { expiry: NOW + 2 * HOUR } }),
      "Invalid signature expiry",
    ],
    ["a broken address", sign({ change: { publicKey: "B62" } }), "Invalid signature"],
    ["data that is not an object", sign({ data: [1] }), "Invalid signature data"],
    ["text that is not JSON", "hello", "Invalid signature json"],
    ["an empty object", "{}", "Invalid signature json"],
    ["no signature", undefined, "Invalid signature json"],
  ] as const)
    it(`refuses ${name}`, () => {
      assert.deepEqual(check(signature), { ok: false, error });
    });
});
