import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import Client from "mina-signer";
import {
  getClassicCreatorCollections,
  parseClassicCreators,
} from "@/lib/classic-creators";
import { CLASSIC_MIGRATION_ACTION } from "@/lib/cms-signature";
import { classicMigrationRequestMail } from "@/lib/mail/classic-migration";
import { SUPPORT } from "@/lib/mail/templates";

const MAILGUN = "https://api.eu.mailgun.net/v3/mail.example.com/messages";
const SLACK = "https://hooks.slack.com/services/T1/B1/secret";

const creatorOne = new Client({ network: "testnet" }).genKeys();
const creatorTwo = new Client({ network: "testnet" }).genKeys();
const stranger = new Client({ network: "testnet" }).genKeys();
const creatorMainnet = new Client({ network: "mainnet" }).genKeys();

function signMigrationRequest(params: {
  keys: { privateKey: string; publicKey: string };
  network?: "testnet" | "mainnet";
  chain?: "mina:devnet" | "mina:mainnet";
  action?: string;
  creatorAddress?: string;
  email?: string;
  discord?: string;
  telegram?: string;
  expiry?: number;
}): string {
  const {
    keys,
    network = "testnet",
    chain = "mina:devnet",
    action = CLASSIC_MIGRATION_ACTION,
    creatorAddress = keys.publicKey,
    email,
    discord,
    telegram,
    expiry = Date.now() + 60 * 60 * 1000,
  } = params;
  const payload = JSON.stringify({
    action,
    chain,
    creatorAddress,
    ...(email !== undefined ? { email } : {}),
    ...(discord !== undefined ? { discord } : {}),
    ...(telegram !== undefined ? { telegram } : {}),
    expiry,
  });
  const { signature } = new Client({ network }).signMessage(
    payload,
    keys.privateKey
  );
  return JSON.stringify({
    data: payload,
    ...signature,
    expiry,
    publicKey: keys.publicKey,
  });
}

describe("classic creator migration endpoint & helpers", () => {
  const savedEnv = { ...process.env };
  const realFetch = globalThis.fetch;
  const realConsoleError = console.error;
  const realConsoleLog = console.log;
  const capturedLogs: string[] = [];

  let mails: { form: FormData }[] = [];
  let slackMessages: { title: string; text: string }[] = [];
  let mailHandler: () => Response | Promise<Response>;
  let slackHandler: () => Response | Promise<Response>;
  let requestClassicMigration: typeof import("@/lib/api/nft/migration").requestClassicMigration;

  const text = (form: FormData, name: string) => String(form.get(name) ?? "");

  before(async () => {
    process.env.NEXT_PUBLIC_CHAIN = "mina:devnet";
    process.env.MAILGUN_API_ENDPOINT = MAILGUN;
    process.env.MAILGUN_API_SEND_KEY = "test-mailgun-key";
    process.env.SLACK_WEBHOOK_URL = SLACK;
    delete process.env.RATE_LIMIT_KV_URL;

    console.error = (...args: unknown[]) => {
      capturedLogs.push(args.map(String).join(" "));
    };
    console.log = (...args: unknown[]) => {
      capturedLogs.push(args.map(String).join(" "));
    };
    globalThis.fetch = (async (
      input: string | URL | Request,
      init?: RequestInit
    ) => {
      const url = String(input instanceof Request ? input.url : input);
      if (url === MAILGUN) {
        mails.push({ form: init?.body as FormData });
        return mailHandler();
      }
      if (url === SLACK) {
        const { blocks } = JSON.parse(String(init?.body));
        slackMessages.push({
          title: blocks[0].text.text,
          text: blocks[1].text.text,
        });
        return slackHandler();
      }
      throw new Error(`Unexpected fetch in test: ${url}`);
    }) as typeof fetch;

    ({ requestClassicMigration } = await import("@/lib/api/nft/migration"));
  });

  after(() => {
    globalThis.fetch = realFetch;
    console.error = realConsoleError;
    console.log = realConsoleLog;
    for (const key of Object.keys(process.env)) {
      if (!(key in savedEnv)) delete process.env[key];
    }
    Object.assign(process.env, savedEnv);
  });

  beforeEach(() => {
    mails = [];
    slackMessages = [];
    capturedLogs.length = 0;
    mailHandler = () => Response.json({ id: "msg-1" });
    slackHandler = () => new Response("ok");
    process.env.CLASSIC_CREATORS = JSON.stringify({
      [creatorOne.publicKey]: ["Sample Alpha"],
      [creatorTwo.publicKey]: ["Sample Beta", "Sample Gamma"],
    });
  });

  it("handles missing, empty, or invalid CLASSIC_CREATORS without leaking the value", async () => {
    const secretSentinel = "SECRET_SHOULD_NEVER_LEAK_42";
    for (const bad of [
      undefined,
      "",
      "   ",
      `not json ${secretSentinel}`,
      `["${secretSentinel}"]`,
      `{"not-an-address":["${secretSentinel}"]}`,
    ]) {
      assert.equal(parseClassicCreators(bad).size, 0);
      assert.deepEqual(
        getClassicCreatorCollections(creatorOne.publicKey, bad),
        []
      );
      process.env.CLASSIC_CREATORS = bad ?? "";
      const sig = signMigrationRequest({
        keys: creatorOne,
        email: "hidden@example.com",
      });
      const res = await requestClassicMigration({
        params: { signature: sig },
        name: "migration:request",
        apiKeyAddress: creatorOne.publicKey,
      });
      assert.equal(res.status, 403);
      const serialized = JSON.stringify(res) + capturedLogs.join("\n");
      assert.ok(!serialized.includes(secretSentinel));
      assert.ok(!serialized.includes("hidden@example.com"));
    }
  });

  it("returns only the queried address's collections and refuses unlisted wallets even with a valid signature", async () => {
    assert.deepEqual(getClassicCreatorCollections(creatorOne.publicKey), [
      "Sample Alpha",
    ]);
    assert.deepEqual(getClassicCreatorCollections(creatorTwo.publicKey), [
      "Sample Beta",
      "Sample Gamma",
    ]);
    assert.deepEqual(getClassicCreatorCollections(stranger.publicKey), []);

    const sig = signMigrationRequest({
      keys: stranger,
      discord: "stranger#0001",
    });
    const res = await requestClassicMigration({
      params: { signature: sig },
      name: "migration:request",
      apiKeyAddress: stranger.publicKey,
    });
    assert.equal(res.status, 403);
    assert.equal(mails.length, 0);
    assert.equal(slackMessages.length, 0);
  });

  it("uses proper singular and plural wording for 1 and 2 collections in both e-mail and Slack", async () => {
    // 1 collection with email + discord
    const sigOne = signMigrationRequest({
      keys: creatorOne,
      email: "alpha@example.com",
      discord: "alpha_dev",
    });
    const resOne = await requestClassicMigration({
      params: { signature: sigOne },
      name: "migration:request",
      apiKeyAddress: creatorOne.publicKey,
    });
    assert.deepEqual(resOne, { status: 200, json: { submitted: true } });
    assert.equal(mails.length, 1);
    assert.equal(slackMessages.length, 1);
    assert.equal(text(mails[0].form, "to"), SUPPORT);
    assert.deepEqual(mails[0].form.getAll("h:Reply-To"), ["alpha@example.com"]);
    assert.match(text(mails[0].form, "subject"), /Mina Devnet.*Sample Alpha/);
    assert.match(text(mails[0].form, "text"), /Collection: Sample Alpha/);
    assert.match(slackMessages[0].title, /Devnet: Classic MinaNFT migration request: Sample Alpha/);
    assert.match(slackMessages[0].text, /\*Collection:\* Sample Alpha/);
    assert.match(slackMessages[0].text, /\*Site network:\* Mina Devnet/);

    // 2 collections with telegram only (Reply-To falls back to SUPPORT)
    mails = [];
    slackMessages = [];
    const sigTwo = signMigrationRequest({
      keys: creatorTwo,
      telegram: "@beta_gamma_creator",
    });
    const resTwo = await requestClassicMigration({
      params: { signature: sigTwo },
      name: "migration:request",
      apiKeyAddress: creatorTwo.publicKey,
    });
    assert.deepEqual(resTwo, { status: 200, json: { submitted: true } });
    assert.equal(mails.length, 1);
    assert.equal(slackMessages.length, 1);
    assert.deepEqual(mails[0].form.getAll("h:Reply-To"), [SUPPORT]);
    assert.match(text(mails[0].form, "subject"), /Sample Beta, Sample Gamma/);
    assert.match(text(mails[0].form, "text"), /Collections: Sample Beta, Sample Gamma/);
    assert.match(text(mails[0].form, "text"), /2 collections/);
    assert.match(slackMessages[0].title, /2 collections/);
    assert.match(slackMessages[0].text, /\*Collections:\* Sample Beta, Sample Gamma/);
    assert.match(slackMessages[0].text, /\*Telegram:\* @beta_gamma_creator/);
  });

  it("escapes HTML in mail templates and checks tag balance", () => {
    const mail = classicMigrationRequestMail({
      site: { url: "https://minatokens.com", network: "Mina Mainnet" },
      creatorAddress: creatorMainnet.publicKey,
      collections: ['<img src=x onerror="alert(1)">'],
      discord: "<script>bad</script>",
    });
    assert.ok(!mail.html.includes("<script>"));
    assert.ok(!mail.html.includes('onerror="'));
    assert.ok(mail.html.length < 50_000);
    assert.ok(mail.html.includes("Mina Mainnet"));
    for (const tag of ["table", "tr", "td", "div", "p"]) {
      assert.equal(
        mail.html.match(new RegExp(`<${tag}[ >]`, "g"))?.length,
        mail.html.match(new RegExp(`</${tag}>`, "g"))?.length,
        tag
      );
    }
  });

  it("validates contacts, rejects header injection / empty contacts, and never puts contact data in logs or errors", async () => {
    const cases = [
      { email: "", discord: "", telegram: "" },
      { email: "bad-email\r\nBcc: evil@example.com" },
      { email: "not-an-email" },
      { discord: "has\nnewline" },
    ];
    for (const contacts of cases) {
      const sig = signMigrationRequest({ keys: creatorOne, ...contacts });
      const res = await requestClassicMigration({
        params: { signature: sig },
        name: "migration:request",
        apiKeyAddress: creatorOne.publicKey,
      });
      assert.equal(res.status, 400);
      const leaked = JSON.stringify(res) + capturedLogs.join("\n");
      assert.ok(!leaked.includes("evil@example.com"));
      assert.ok(!leaked.includes("not-an-email"));
      assert.ok(!leaked.includes("has\nnewline"));
    }
  });

  it("sends e-mail and Slack concurrently with Promise.all and handles partial, total, and slow delivery (B4)", async () => {
    // 1. Both slow (80ms each) should complete in ~80ms, not ~160ms
    const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));
    mailHandler = async () => {
      await delay(80);
      return Response.json({ id: "slow-1" });
    };
    slackHandler = async () => {
      await delay(80);
      return new Response("ok");
    };
    const t0 = Date.now();
    const slowRes = await requestClassicMigration({
      params: {
        signature: signMigrationRequest({
          keys: creatorOne,
          email: "parallel@example.com",
        }),
      },
      name: "migration:request",
      apiKeyAddress: creatorOne.publicKey,
    });
    const elapsed = Date.now() - t0;
    assert.equal(slowRes.status, 200);
    assert.ok(elapsed < 150, `Expected parallel execution < 150ms, got ${elapsed}ms`);

    // 2. Mail fails, Slack works -> 200, the creator sees no internal details
    const freshA = new Client({ network: "testnet" }).genKeys();
    const freshB = new Client({ network: "testnet" }).genKeys();
    const freshC = new Client({ network: "testnet" }).genKeys();
    process.env.CLASSIC_CREATORS = JSON.stringify({
      [freshA.publicKey]: ["Sample A"],
      [freshB.publicKey]: ["Sample B"],
      [freshC.publicKey]: ["Sample C"],
    });

    mailHandler = () => new Response("error", { status: 500 });
    slackHandler = () => new Response("ok");
    const mailFailRes = await requestClassicMigration({
      params: {
        signature: signMigrationRequest({
          keys: freshA,
          discord: "secret_discord_A",
        }),
      },
      name: "migration:request",
      apiKeyAddress: freshA.publicKey,
    });
    assert.equal(mailFailRes.status, 200);
    assert.deepEqual(mailFailRes.json, { submitted: true });

    // 3. Slack fails, Mail works -> 200, the creator sees no internal details
    mailHandler = () => Response.json({ id: "ok" });
    slackHandler = () => new Response("down", { status: 503 });
    const slackFailRes = await requestClassicMigration({
      params: {
        signature: signMigrationRequest({
          keys: freshB,
          telegram: "@secret_tg_B",
        }),
      },
      name: "migration:request",
      apiKeyAddress: freshB.publicKey,
    });
    assert.equal(slackFailRes.status, 200);
    assert.deepEqual(slackFailRes.json, { submitted: true });

    // 4. Both fail -> 503 mentioning support@minanft.io and zero contact leak
    mailHandler = () => new Response("down", { status: 500 });
    slackHandler = () => new Response("down", { status: 500 });
    const bothFailRes = await requestClassicMigration({
      params: {
        signature: signMigrationRequest({
          keys: freshC,
          email: "private_c@example.com",
          discord: "private_discord_c",
          telegram: "@private_tg_c",
        }),
      },
      name: "migration:request",
      apiKeyAddress: freshC.publicKey,
    });
    assert.equal(bothFailRes.status, 503);
    assert.ok(
      (bothFailRes.json as { error: string }).error.includes(SUPPORT)
    );
    const allLogsAndResponses =
      JSON.stringify([mailFailRes, slackFailRes, bothFailRes]) +
      capturedLogs.join("\n");
    for (const secretContact of [
      "secret_discord_A",
      "@secret_tg_B",
      "private_c@example.com",
      "private_discord_c",
      "@private_tg_c",
    ]) {
      assert.ok(
        !allLogsAndResponses.includes(secretContact),
        `Contact data leaked into logs/response: ${secretContact}`
      );
    }
  });
});
