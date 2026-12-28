import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";

/**
 * Every exported function of a "use server" file can be called by any browser.
 * A new one must check its parameters, have a limit, and be added here.
 */
const APPROVED: Record<string, string[]> = {
  "src/actions/content.ts": [
    "arweaveTxStatus",
    "generateImage",
    "pinImage",
    "pinTokenMetadata",
    "registerToken",
  ],
  "src/actions/info.ts": [
    "algoliaGetToken",
    "algoliaGetTokenList",
    "balance",
    "bidInfo",
    "checkAddress",
    "checkMintData",
    "getAccountNonce",
    "getBalances",
    "getOrderbook",
    "getTokenBids",
    "getTokenHoldersByTokenId",
    "getTokenOffers",
    "getTokenState",
    "getTransactionsByToken",
    "offerInfo",
  ],
  "src/actions/transaction.ts": [
    "airdropTransaction",
    "deployToken",
    "getResult",
    "getTxStatusFast",
    "proveTransactions",
    "sendJobTransaction",
    "tokenTransaction",
  ],
  "src/actions/user.ts": [
    "batchLikesCounts",
    "generateSubscription",
    "getApiCalls",
    "getLike",
    "getUsersLikes",
    "likesCount",
    "writeLike",
  ],
};

const root = new URL("..", import.meta.url).pathname;
const files = ["src", "tokens"]
  .flatMap((folder) =>
    readdirSync(root + folder, { recursive: true, encoding: "utf8" }).map(
      (file) => `${folder}/${file}`
    )
  )
  .filter((file) => /\.(ts|tsx|js|jsx|mjs)$/.test(file));

function source(file: string): string {
  return readFileSync(root + file, "utf8");
}

describe("functions that a browser can call", () => {
  it("are only in the approved files", () => {
    const found = files.filter((file) =>
      /^\s*["']use server["']/m.test(source(file))
    );
    assert.deepEqual(found.sort(), Object.keys(APPROVED));
  });

  for (const [file, approved] of Object.entries(APPROVED))
    it(`${file} exports only approved functions, and each one has a limit`, () => {
      const text = source(file);
      const parts = text.split(/^export async function /m).slice(1);
      const names = parts.map((part) => part.match(/^\w+/)?.[0] ?? "");
      assert.deepEqual([...names].sort(), approved);
      assert.equal(text.match(/^export /gm)?.length, approved.length);
      for (const [index, part] of parts.entries())
        assert.match(
          part,
          /await (isLimited|checkLimits)\(/,
          `${names[index]} has no limit`
        );
    });

  it("server modules cannot get into the files for the browser", () => {
    const secrets =
      /process\.env\.(?!NEXT_PUBLIC_|NODE_ENV)\w+|\} =\s*process\.env|from "@\/lib\/db"/;
    // these files are used by the server and have no secrets in the browser: Next.js replaces the values with undefined
    const allowed = ["src/lib/chain.ts", "src/lib/metadata-receipt.ts"];
    const unprotected = files.filter((file) => {
      const text = source(file);
      return (
        !file.startsWith("src/pages/api/") &&
        !allowed.includes(file) &&
        file !== "src/lib/db.ts" &&
        secrets.test(text) &&
        !text.includes('import "server-only"') &&
        !(file in APPROVED)
      );
    });
    assert.deepEqual(unprotected, []);
  });
});
