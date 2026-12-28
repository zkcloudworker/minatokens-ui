import assert from "node:assert/strict";
import { before, describe, it } from "node:test";

describe("rateLimit without Redis", () => {
  let rateLimit: typeof import("@/lib/rate-limit").rateLimit;

  before(async () => {
    // both are read by the module
    process.env.NEXT_PUBLIC_CHAIN ??= "mina:devnet";
    delete process.env.RATE_LIMIT_KV_URL;
    ({ rateLimit } = await import("@/lib/rate-limit"));
  });

  it("still counts, and every caller on its own", async () => {
    const limit = { name: "test", points: 3, duration: 60 };
    for (let i = 0; i < 3; i++)
      assert.equal(await rateLimit(limit, "one"), false);
    assert.equal(await rateLimit(limit, "one"), true);
    assert.equal(await rateLimit(limit, "two"), false);
  });
});
