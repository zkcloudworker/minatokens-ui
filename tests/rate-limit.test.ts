import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { rateLimit } from "@/lib/rate-limit";

describe("rateLimit without a working Redis", () => {
  const { RATE_LIMIT_KV_URL } = process.env;
  before(() => {
    delete process.env.RATE_LIMIT_KV_URL;
  });
  after(() => {
    if (RATE_LIMIT_KV_URL) process.env.RATE_LIMIT_KV_URL = RATE_LIMIT_KV_URL;
  });

  it("still counts, and every caller on its own", async () => {
    const limit = { name: "test", points: 3, duration: 60 };
    for (let i = 0; i < 3; i++)
      assert.equal(await rateLimit(limit, "one"), false);
    assert.equal(await rateLimit(limit, "one"), true);
    assert.equal(await rateLimit(limit, "two"), false);
  });
});
