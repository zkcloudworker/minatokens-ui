import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  arweaveRawUrl,
  canOptimizeImage,
  tokenImageSources,
} from "@/lib/arweave-url";
import { clientIpKey } from "@/lib/client-ip";
import { imageType } from "@/lib/image-type";
import { isMetadataReceipt, metadataReceipt } from "@/lib/metadata-receipt";
import { hasPrivateKey, withoutPrivateKeys } from "@/lib/private-keys";
import { isPublicHttpsUrl } from "@/lib/public-url";
import {
  addressList,
  isAddress,
  isArweaveHash,
  isJobId,
  isTokenId,
  isTxHash,
  wholeNumber,
} from "@/lib/validate";
import { pickTokenInfo } from "@/tokens/lib/info";

const ADDRESS = "B62qjYPVrLrDoYaDtPnpCJzLE4v3Wzb76Mz9YbTD4Xtc3Zm9gxoWf9t";
/** not a real key, only the same form */
const KEY = `EK${"F".repeat(50)}`;

describe("withoutPrivateKeys", () => {
  it("removes every private key field of the API types", () => {
    const types = readFileSync(
      new URL(
        "../node_modules/@silvana-one/api/dist/node/client/types.gen.d.ts",
        import.meta.url
      ),
      "utf8"
    );
    const names = new Set(
      Array.from(types.matchAll(/(\w*private\w*)\??: string/gi), (m) => m[1])
    );
    assert.ok(names.has("offerPrivateKey") && names.size >= 7);
    const request = Object.fromEntries(
      Array.from(names, (name) => [name, "value"])
    );
    assert.deepEqual(withoutPrivateKeys(request), {});
  });

  it("removes keys at any depth, and by the value too", () => {
    const tx = {
      sender: ADDRESS,
      amount: 5,
      request: {
        nftSellParams: { offerPrivateKey: KEY, price: 7 },
        nftMintParams: { addressPrivateKey: KEY, expiry: 9 },
        list: [{ bidPrivateKey: KEY, to: ADDRESS }],
        other: KEY,
      },
    };
    assert.deepEqual(withoutPrivateKeys(tx), {
      sender: ADDRESS,
      amount: 5,
      request: {
        nftSellParams: { price: 7 },
        nftMintParams: { expiry: 9 },
        list: [{ to: ADDRESS }],
      },
    });
    assert.equal(tx.request.other, KEY, "the original is not changed");
  });

  it("keeps everything else, also a long text with a similar part", () => {
    const value = { proverPayload: `{"a":"x${KEY}y"}`, none: null, no: undefined };
    assert.deepEqual(withoutPrivateKeys(value), value);
  });
});

describe("hasPrivateKey", () => {
  it("finds a key at any depth, in a text and in a name", () => {
    for (const value of [
      KEY,
      `my key is ${KEY}.`,
      JSON.stringify({ traits: [{ key: "a", value: KEY }] }),
      { nftData: { list: [{ note: KEY }] } },
      { [KEY]: 1 },
    ])
      assert.equal(hasPrivateKey(value), true);
  });

  it("accepts everything else", () => {
    for (const value of [
      undefined,
      null,
      5,
      7n,
      new Date(),
      ADDRESS,
      `x${KEY}y`,
      { name: "EK", addressPrivateKey: undefined, list: [ADDRESS] },
    ])
      assert.equal(hasPrivateKey(value), false);
  });
});

describe("the database", () => {
  it("refuses every query with a private key, before it is sent", async () => {
    // nothing listens there, so a query that is not refused fails in another way
    process.env.POSTGRES_PRISMA_URL = "postgresql://none:none@127.0.0.1:1/none";
    const { prisma } = await import("@/lib/db");
    const refused = /must not get into the database/;
    const nft = {
      chain: "mina_devnet" as const,
      collectionAddress: ADDRESS,
      createdBy: ADDRESS,
      name: "NFT",
      imageURL: "ipfs",
    };
    await assert.rejects(
      async () => prisma.nFTCMS.create({ data: { ...nft, description: KEY } }),
      refused
    );
    await assert.rejects(
      async () =>
        prisma.nFTCMS.createMany({
          data: [nft, { ...nft, nftData: JSON.stringify({ key: KEY }) }],
        }),
      refused
    );
    await assert.rejects(
      async () => prisma.nFTCMS.create({ data: nft }),
      (error: Error) => !refused.test(error.message)
    );
  });
});

describe("checks of values from a browser", () => {
  it("accept only text of the right form", () => {
    assert.equal(isAddress(ADDRESS), true);
    for (const value of [
      undefined,
      "",
      { not: "" },
      [ADDRESS],
      `${ADDRESS}/../x`,
      ADDRESS.slice(1),
    ])
      assert.equal(isAddress(value), false);
    assert.equal(
      isTokenId("wSHV2S4qX9jFsLjQo8r1BsMLH2ZRKsZx6EJd1sbozGPieEC4Jf"),
      true
    );
    assert.equal(isTokenId("x?page=1"), false);
    assert.equal(
      isTxHash("5JuV47jgqkXsBXEqg4xMA1q8p8MEbSNHd3Pj4jbh1zJ2pXZtnZTh"),
      true
    );
    assert.equal(isTxHash("../accounts"), false);
    assert.equal(
      isJobId("skI0XKtRmr2NahT2bHgbnVmjZDlGe1lKCXZfjbqjKOEnwp"),
      true
    );
    assert.equal(isJobId({}), false);
    assert.equal(
      isArweaveHash("DE6IatWeT6V6uhmKIVAcGU4mrGVInNkhPM9-A1X_wA4"),
      true
    );
  });

  it("limit lists and numbers", () => {
    assert.deepEqual(addressList([ADDRESS, ADDRESS, "x", 1], 10), [ADDRESS]);
    assert.deepEqual(addressList("x", 10), []);
    assert.equal(wholeNumber(500, 1, 100, 5), 100);
    assert.equal(wholeNumber(-1, 0, 100, 5), 0);
    assert.equal(wholeNumber("7", 1, 100, 5), 5);
    assert.equal(wholeNumber(Number.NaN, 1, 100, 5), 5);
  });
});

describe("clientIpKey", () => {
  const key = (headers: Record<string, string>) =>
    clientIpKey((name) => headers[name]);

  it("prefers the header with the address of the caller", () => {
    assert.equal(
      key({ "x-real-ip": "1.2.3.4", "x-forwarded-for": "5.6.7.8" }),
      "1.2.3.4"
    );
    assert.equal(key({ "x-forwarded-for": "5.6.7.8, 9.9.9.9" }), "5.6.7.8");
    assert.equal(key({ "x-real-ip": "::ffff:1.2.3.4" }), "1.2.3.4");
    assert.equal(key({}), "unknown");
  });

  it("counts an IPv6 network of one customer as one caller", () => {
    const expected = "2001:db8:1:2::/64";
    assert.equal(key({ "x-real-ip": "2001:db8:1:2:3:4:5:6" }), expected);
    assert.equal(key({ "x-real-ip": "2001:0DB8:0001:0002::9" }), expected);
    assert.equal(key({ "x-real-ip": "2001:db8::1" }), "2001:db8:0:0::/64");
    assert.equal(key({ "x-real-ip": "::1" }), "0:0:0:0::/64");
  });
});

describe("metadata of tokens", () => {
  it("keep only known fields and web links", () => {
    assert.deepEqual(
      pickTokenInfo({
        symbol: "TEST",
        name: "Test",
        image: "https://arweave.net/x",
        website: "javascript:alert(1)",
        twitter: " JavaScript:alert(1)",
        telegram: "name",
        rating: 1000,
        status: "featured",
        tokenAddress: ADDRESS,
        likes: 5,
        adminContractsCode: ["https://github.com/x", "data:text/html,x", 5],
      }),
      {
        symbol: "TEST",
        name: "Test",
        image: "https://arweave.net/x",
        telegram: "name",
        adminContractsCode: ["https://github.com/x"],
      }
    );
    for (const value of [null, [], "text", 5])
      assert.equal(pickTokenInfo(value), undefined);
  });

  it("have a receipt for exactly this text and this hash", () => {
    const receipt = metadataReceipt("hash", "text", "secret");
    assert.equal(isMetadataReceipt(receipt, "hash", "text", "secret"), true);
    assert.equal(isMetadataReceipt(receipt, "hash", "text2", "secret"), false);
    assert.equal(isMetadataReceipt(receipt, "hash2", "text", "secret"), false);
    assert.equal(isMetadataReceipt(receipt, "hash", "text", "other"), false);
    assert.equal(isMetadataReceipt(undefined, "hash", "text", "secret"), false);
  });
});

describe("addresses of files", () => {
  it("are downloaded only from public hosts", () => {
    for (const url of [
      "https://arweave.net/abc",
      "https://raw.githubusercontent.com/a/b/main/c.json",
    ])
      assert.equal(isPublicHttpsUrl(url), true, url);
    for (const url of [
      "http://arweave.net/abc",
      "https://127.0.0.1/x",
      "https://2130706433/x",
      "https://0x7f000001/x",
      "https://[::1]/x",
      "https://localhost/x",
      "https://db.internal/x",
      "https://user:pass@arweave.net/x",
      "https://arweave.net:8443/x",
      "ipfs://x",
      "x",
    ])
      assert.equal(isPublicHttpsUrl(url), false, url);
  });

  it("are resized only for this site and Arweave", () => {
    assert.equal(canOptimizeImage("/launchpad.png"), true);
    assert.equal(canOptimizeImage("https://arweave.net/x"), true);
    assert.equal(canOptimizeImage("https://abc.arweave.net/x"), true);
    assert.equal(canOptimizeImage("//example.com/x.png"), false);
    assert.equal(canOptimizeImage("https://example.com/arweave.net/"), false);
    assert.equal(canOptimizeImage("https://arweave.net.example.com/"), false);
  });

  it("have a second address on Arweave, and a placeholder", () => {
    const hash = "3uc3ET6bLfivX7Tp_D8AylgKs0fWif3GOzf_0cn3GMw";
    const raw = `https://arweave.net/raw/${hash}`;
    for (const url of [
      `https://arweave.net/${hash}`,
      `https://arweave.net/${hash}/logo.png`,
      `https://abc.arweave.net/${hash}`,
    ]) {
      assert.equal(arweaveRawUrl(url), raw, url);
      assert.deepEqual(tokenImageSources(url), [url, raw, "/launchpad.png"]);
    }
    assert.equal(canOptimizeImage(raw), true);
    for (const url of [
      raw,
      "https://example.com/x.png",
      `https://example.com/arweave.net/${hash}`,
      "/launchpad.png",
    ])
      assert.equal(arweaveRawUrl(url), undefined, url);
    assert.deepEqual(tokenImageSources("https://example.com/x.png"), [
      "https://example.com/x.png",
      "/launchpad.png",
    ]);
    assert.deepEqual(tokenImageSources(undefined), ["/launchpad.png"]);
    assert.deepEqual(tokenImageSources(""), ["/launchpad.png"]);
  });
});

describe("imageType", () => {
  const type = (bytes: string) =>
    imageType(Buffer.from(bytes, "latin1").toString("base64"));

  it("knows the type by the first bytes", () => {
    assert.equal(type("\x89PNG\r\n\x1a\n0000"), "image/png");
    assert.equal(type("\xff\xd8\xff\xe0000"), "image/jpeg");
    assert.equal(type("GIF89a000"), "image/gif");
    assert.equal(type("RIFF0000WEBPVP8 "), "image/webp");
    assert.equal(type("<svg onload=alert(1)>"), undefined);
    assert.equal(type(""), undefined);
    assert.equal(imageType("this is not base64!"), undefined);
  });
});
