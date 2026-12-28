/**
 * Goes through the REST API on devnet with real transactions and proofs:
 * launch, mint, transfer, offer, buy, bid, sell, withdraw and burn for a token;
 * launch, mint, sell, buy and transfer for an NFT.
 * It takes about 40 minutes and spends devnet MINA.
 *
 *   API_URL=http://localhost:3000/api/v1/ API_KEY=... TEST_KEYS_FILE=... \
 *     node --import tsx tests/devnet/rest-api.mts [token] [nft]
 *
 * TEST_KEYS_FILE is a JSON file with devnet accounts that have some MINA:
 * { "accounts": [{ "role", "publicKey", "privateKey" }] } with the roles admin,
 * user1, user2, user3, user4, bidder and buyer.
 * With NFT_COLLECTION, the NFT is minted in this collection of user3.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import * as api from "@silvana-one/api";
import Client from "mina-signer";

const {
  API_URL,
  API_KEY,
  TEST_KEYS_FILE,
  NFT_NAME,
  NFT_STORAGE,
  NFT_METADATA,
  NFT_COLLECTION,
} = process.env;
if (!API_URL || !API_KEY || !TEST_KEYS_FILE)
  throw new Error("API_URL, API_KEY and TEST_KEYS_FILE are needed");
api.config({
  apiKey: API_KEY,
  chain: "mina:devnet",
  baseUrl: API_URL,
  throwOnError: false,
});

interface Account {
  role: string;
  publicKey: string;
  privateKey: string;
}
const { accounts } = JSON.parse(readFileSync(TEST_KEYS_FILE, "utf8")) as {
  accounts: Account[];
};
function account(role: string): Account {
  const found = accounts.find((item) => item.role === role);
  if (!found) throw new Error(`${TEST_KEYS_FILE} has no account ${role}`);
  return found;
}
const admin = account("admin");
const user1 = account("user1");
const user2 = account("user2");
const user3 = account("user3");
const user4 = account("user4");
const bidder = account("bidder");
const buyer = account("buyer");

const signer = new Client({ network: "testnet" });
const units = (amount: number) => Math.round(amount * 1e9);
const say = (...parts: unknown[]) =>
  console.log(new Date().toISOString().slice(11, 19), ...parts);

type Answer<T> = { data?: T; error?: unknown; response?: Response };

/** The answer of the API. Requests above the limit are repeated. */
async function ask<T>(name: string, call: () => Promise<Answer<T>>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    const { data, error, response } = await call();
    if (data !== undefined) return data;
    if (response?.status !== 429 || attempt > 10)
      throw new Error(`${name}: ${response?.status} ${JSON.stringify(error)}`);
    await sleep(15_000);
  }
}

/** The nodes can be some seconds behind after a block. */
async function eventually<T>(
  what: string,
  expected: T,
  read: () => Promise<T>
): Promise<void> {
  let value = await read();
  for (let i = 0; i < 20 && value !== expected; i++) {
    await sleep(10_000);
    value = await read();
  }
  assert.equal(value, expected, what);
  say("ok", what, value);
}

type AnyTransaction = api.TokenTransaction | api.NftTransaction;

/** Signs the transaction, proves it in the cloud, and waits until it is in a block. */
async function execute<T extends AnyTransaction>(
  name: string,
  from: Account,
  build: () => Promise<Answer<T>>
): Promise<T> {
  const tx = await ask(name, build);
  const { data } = signer.signTransaction(
    tx.minaSignerPayload as Parameters<typeof signer.signTransaction>[0],
    from.privateKey
  );
  const job = await ask(`${name}: prove`, () =>
    api.prove({
      body: { tx, signedData: JSON.stringify(data) } as api.ProveData["body"],
    })
  );
  say(name, "job", job.jobId);

  let hash: string | undefined;
  for (let i = 0; i < 120 && !hash; i++) {
    await sleep(10_000);
    const proof = await ask(`${name}: proof`, () =>
      api.getProof({ body: { jobId: job.jobId } })
    );
    const result = proof.results?.[0];
    if (!proof.success || proof.jobStatus === "failed" || result?.error)
      throw new Error(`${name}: the job failed: ${result?.error ?? proof.error}`);
    hash = result?.hash;
  }
  assert.ok(hash, `${name}: no transaction after 20 minutes`);
  say(name, "sent", hash);

  for (let i = 0; i < 90; i++) {
    await sleep(20_000);
    const status = await ask(`${name}: status`, () =>
      api.txStatus({ body: { hash } })
    );
    if (status.status === "applied") {
      say(name, "is in a block");
      return tx;
    }
    if (status.status === "failed")
      throw new Error(`${name}: failed: ${JSON.stringify(status)}`);
  }
  throw new Error(`${name}: not in a block after 30 minutes`);
}

async function balance(address: string, tokenAddress?: string) {
  const answer = await ask("balance", () =>
    api.getTokenBalance({ body: { address, tokenAddress } })
  );
  return Number(answer.balance ?? 0);
}

async function testToken(): Promise<void> {
  const launch = await execute("token launch", admin, () =>
    api.launchToken({
      body: {
        txType: "token:launch",
        adminContract: "standard",
        sender: admin.publicKey,
        symbol: "TEST",
        decimals: 9,
        uri: "https://minatokens.com",
        memo: "test launch",
      },
    })
  );
  const tokenAddress =
    "tokenAddress" in launch.request ? launch.request.tokenAddress : undefined;
  assert.ok(tokenAddress);
  say("token", tokenAddress);
  const holds = (who: Account, amount: number) =>
    eventually(`${who.role} has tokens`, units(amount), () =>
      balance(who.publicKey, tokenAddress)
    );

  await execute("mint", admin, () =>
    api.mintTokens({
      body: {
        txType: "token:mint",
        sender: admin.publicKey,
        tokenAddress,
        to: user1.publicKey,
        amount: units(1000),
      },
    })
  );
  await holds(user1, 1000);
  const info = await ask("token info", () =>
    api.getTokenInfo({ body: { tokenAddress } })
  );
  assert.equal(info.tokenSymbol, "TEST");
  assert.equal(info.adminAddress, admin.publicKey);

  // 0.02 MINA for a token
  const [offer, bid] = await Promise.all([
    execute("offer", user1, () =>
      api.tokenOffer({
        body: {
          txType: "token:offer:create",
          sender: user1.publicKey,
          tokenAddress,
          amount: units(100),
          price: units(0.02),
        },
      })
    ),
    execute("bid", bidder, () =>
      api.tokenBid({
        body: {
          txType: "token:bid:create",
          sender: bidder.publicKey,
          tokenAddress,
          amount: units(100),
          price: units(0.02),
        },
      })
    ),
    execute("mint to user2", admin, () =>
      api.mintTokens({
        body: {
          txType: "token:mint",
          sender: admin.publicKey,
          tokenAddress,
          to: user2.publicKey,
          amount: units(500),
        },
      })
    ),
  ]);
  const offerAddress =
    "offerAddress" in offer.request ? offer.request.offerAddress : undefined;
  const bidAddress =
    "bidAddress" in bid.request ? bid.request.bidAddress : undefined;
  assert.ok(offerAddress && bidAddress);
  await Promise.all([holds(user1, 900), holds(user2, 500)]);

  await Promise.all([
    execute("buy", buyer, () =>
      api.buyTokens({
        body: {
          txType: "token:offer:buy",
          sender: buyer.publicKey,
          tokenAddress,
          offerAddress,
          amount: units(40),
          price: units(0.02),
        },
      })
    ),
    execute("sell", user2, () =>
      api.sellTokens({
        body: {
          txType: "token:bid:sell",
          sender: user2.publicKey,
          tokenAddress,
          bidAddress,
          amount: units(30),
          price: units(0.02),
        },
      })
    ),
    execute("transfer", user1, () =>
      api.transferTokens({
        body: {
          txType: "token:transfer",
          sender: user1.publicKey,
          tokenAddress,
          to: user4.publicKey,
          amount: units(50),
        },
      })
    ),
  ]);
  await Promise.all([
    holds(buyer, 40),
    holds(bidder, 30),
    holds(user2, 470),
    holds(user4, 50),
  ]);

  await Promise.all([
    execute("withdraw the offer", user1, () =>
      api.withdrawTokenOffer({
        body: {
          txType: "token:offer:withdraw",
          sender: user1.publicKey,
          tokenAddress,
          offerAddress,
          amount: units(60),
        },
      })
    ),
    execute("withdraw the bid", bidder, () =>
      api.withdrawTokenBid({
        body: {
          txType: "token:bid:withdraw",
          sender: bidder.publicKey,
          tokenAddress,
          bidAddress,
          // in MINA: 70 tokens for 0.02
          amount: units(1.4),
        },
      })
    ),
    execute("burn", user2, () =>
      api.burnTokens({
        body: {
          txType: "token:burn",
          sender: user2.publicKey,
          from: user2.publicKey,
          tokenAddress,
          amount: units(20),
        },
      })
    ),
  ]);
  await Promise.all([holds(user1, 910), holds(user2, 450)]);
}

async function launchCollection(
  masterNFT: api.NftMintParams
): Promise<string | undefined> {
  const launch = await execute("collection launch", user3, () =>
    api.launchNftCollection({
      body: {
        txType: "nft:launch",
        adminContract: "standard",
        sender: user3.publicKey,
        collectionName: "Test collection",
        symbol: "TNFT",
        memo: "test launch",
        masterNFT,
      },
    })
  );
  return "collectionAddress" in launch.request
    ? launch.request.collectionAddress
    : undefined;
}

async function testNft(): Promise<void> {
  assert.ok(
    NFT_NAME && NFT_STORAGE && NFT_METADATA,
    "NFT_NAME, NFT_STORAGE and NFT_METADATA are needed: the name, the IPFS hash and the root of metadata that are already on IPFS"
  );
  // the API shows an NFT only if its name is the same as in the metadata
  const nft = {
    name: NFT_NAME,
    data: { owner: user3.publicKey, canChangeOwnerByProof: true },
    metadata: NFT_METADATA,
    storage: NFT_STORAGE,
  };
  const collectionAddress = NFT_COLLECTION ?? (await launchCollection(nft));
  assert.ok(collectionAddress);
  say("collection", collectionAddress);

  const mint = await execute("NFT mint", user3, () =>
    api.mintNft({
      body: {
        txType: "nft:mint",
        sender: user3.publicKey,
        collectionAddress,
        nftMintParams: nft,
      },
    })
  );
  const nftAddress =
    "nftMintParams" in mint.request
      ? mint.request.nftMintParams.address
      : undefined;
  assert.ok(nftAddress);
  say("NFT", nftAddress);
  const readNft = () =>
    ask("NFT info", () =>
      api.getNftInfo({ body: { collectionAddress, nftAddress } })
    );
  const ownedBy = (who: Account) =>
    eventually(`the NFT belongs to ${who.role}`, who.publicKey, async () =>
      readNft().then(
        ({ nft }) => nft.owner,
        () => ""
      )
    );
  await ownedBy(user3);

  // prices of NFTs are in MINA, prices of tokens are in nanomina
  const price = 0.5;
  await execute("NFT sell", user3, () =>
    api.sellNft({
      body: {
        txType: "nft:sell",
        sender: user3.publicKey,
        collectionAddress,
        nftAddress,
        nftSellParams: { price },
      },
    })
  );
  await eventually("the NFT has a price", price, async () =>
    Number((await readNft()).nft.price)
  );
  await execute("NFT buy", user4, () =>
    api.buyNft({
      body: {
        txType: "nft:buy",
        sender: user4.publicKey,
        collectionAddress,
        nftAddress,
        nftBuyParams: { price },
      },
    })
  );
  await ownedBy(user4);
  await execute("NFT transfer", user4, () =>
    api.transferNft({
      body: {
        txType: "nft:transfer",
        sender: user4.publicKey,
        collectionAddress,
        nftAddress,
        nftTransferParams: { from: user4.publicKey, to: user3.publicKey },
      },
    })
  );
  await ownedBy(user3);
}

const chosen = process.argv.slice(2);
const tests = { token: testToken, nft: testNft };
const results = await Promise.allSettled(
  Object.entries(tests)
    .filter(([name]) => chosen.length === 0 || chosen.includes(name))
    .map(async ([name, test]) => {
      await test();
      say("PASSED", name);
    })
);
for (const result of results)
  if (result.status === "rejected") {
    console.error(result.reason);
    process.exitCode = 1;
  }
