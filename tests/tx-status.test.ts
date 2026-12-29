import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";

const HASH = "5JtecRMSwpCdsbn3r81XsTX5FMcedyjDW4wUjMkkCxRFCA8dv46Q";

/** Answers for Blockberry and for the node, which is asked for its last blocks. */
function network(params: {
  blockberry: object;
  included?: boolean;
  failureReason?: object[];
}) {
  const asked: string[] = [];
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = String(input instanceof Request ? input.url : input);
    const blockberry = url.includes("blockberry");
    asked.push(blockberry ? "blockberry" : "node");
    return Response.json(
      blockberry
        ? params.blockberry
        : {
            data: {
              bestChain: [
                {
                  protocolState: { consensusState: { blockHeight: "100" } },
                  transactions: {
                    zkappCommands: params.included
                      ? [
                          {
                            hash: HASH,
                            failureReason: params.failureReason ?? null,
                          },
                        ]
                      : [],
                  },
                },
              ],
            },
          }
    );
  }) as typeof fetch;
  return asked;
}

async function status() {
  // the module reads the key when it is loaded
  process.env.BLOCKBERRY_API = "test";
  const { getTransactionStatus } = await import("@/lib/api/transaction/status");
  const { json } = await getTransactionStatus({
    params: { hash: HASH },
    name: "transaction:status" as never,
    apiKeyAddress: "",
  });
  return (json as { status?: string }).status;
}

describe("Transaction status", () => {
  const realFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  it("should ask the node if Blockberry is behind", async () => {
    const asked = network({
      blockberry: { txStatus: "pending" },
      included: true,
    });
    assert.equal(await status(), "applied");
    assert.ok(asked.includes("node"));
  });

  it("should answer failed if the node says so", async () => {
    network({
      blockberry: { txStatus: "pending" },
      included: true,
      failureReason: [{ index: "1", failures: ["Overflow"] }],
    });
    assert.equal(await status(), "failed");
  });

  it("should answer pending if the node does not have it either", async () => {
    network({ blockberry: { txStatus: "pending" } });
    assert.equal(await status(), "pending");
  });

  it("should not ask the node if Blockberry knows the result", async () => {
    const asked = network({ blockberry: { txStatus: "failed" } });
    assert.equal(await status(), "failed");
    assert.deepEqual(asked, ["blockberry"]);
  });

  it("should answer unknown if nobody knows the transaction", async () => {
    network({ blockberry: {} });
    assert.equal(await status(), "unknown");
  });
});
