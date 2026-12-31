import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { after, before, beforeEach, describe, it } from "node:test";
import { decodeJwt } from "jose";
import {
  apiKeyMail,
  keyExistsMail,
  SUPPORT,
  subscriptionMail,
} from "@/lib/mail/templates";
import { hasPrivateKey } from "@/lib/private-keys";

const ADDRESS = "B62qjYPVrLrDoYaDtPnpCJzLE4v3Wzb76Mz9YbTD4Xtc3Zm9gxoWf9t";
const MAILGUN = "https://api.eu.mailgun.net/v3/mail.example.com/messages";
const SLACK = "https://hooks.slack.com/services/T1/B1/secret";

/** The tables that the code uses, in memory. */
interface Row extends Record<string, unknown> {
  email?: string;
}
const tables: Record<string, Map<string, Row>> = {};
function table(name: string, id: string) {
  tables[name] = new Map();
  const find = (where: Row) => tables[name].get(String(where[id])) ?? null;
  return {
    findUnique: async ({ where }: { where: Row }) => find(where),
    // like the database: any case, and "_" fits every character
    findMany: async ({ where }: { where: { email: { equals: string } } }) => {
      const pattern = where.email.equals
        .replace(/[.+]/g, "\\$&")
        .replaceAll("_", ".");
      return [...tables[name].entries()]
        .filter(([key]) => new RegExp(`^${pattern}$`, "i").test(key))
        .map(([key, row]) => ({ ...row, [id]: key }));
    },
    create: async ({ data }: { data: Row }) => {
      tables[name].set(String(data[id]), data);
    },
    upsert: async (query: { where: Row; update: Row; create: Row }) => {
      const row = find(query.where);
      tables[name].set(
        String(query.where[id]),
        row ? { ...row, ...query.update } : { subscribed: true, ...query.create }
      );
    },
    updateMany: async ({ where, data }: { where: Row; data: Row }) => {
      const row = find(where);
      if (row) Object.assign(row, data);
    },
  };
}
const fakes: Record<string, unknown> = {
  addressBlacklist: table("addressBlacklist", "address"),
  emailBlacklist: table("emailBlacklist", "email"),
  discordBlacklist: table("discordBlacklist", "discord"),
  aPIKey: table("aPIKey", "address"),
  aPIKeyHistory: table("aPIKeyHistory", "address"),
  emailSubscriptions: table("emailSubscriptions", "email"),
};

/** What Mailgun and Slack got, and what they answer. */
let mails: { form: FormData; authorization: string }[] = [];
let messages: { title: string; text: string }[] = [];
let mailgun: () => Response | Promise<Response>;
let slack: () => Response | Promise<Response>;
const fakeFetch = (async (input: string | URL | Request, init?: RequestInit) => {
  const url = String(input instanceof Request ? input.url : input);
  if (url === MAILGUN) {
    mails.push({
      form: init?.body as FormData,
      authorization: new Headers(init?.headers).get("authorization") ?? "",
    });
    return mailgun();
  }
  if (url === SLACK) {
    const { blocks } = JSON.parse(String(init?.body));
    messages.push({ title: blocks[0].text.text, text: blocks[1].text.text });
    return slack();
  }
  // Blockberry knows no scam address, everything else has no network
  if (url.startsWith("https://api.blockberry.one/")) return Response.json([]);
  throw new Error("The tests have no network");
}) as typeof fetch;

let generateApiKey: typeof import("@/lib/api/key").generateApiKey;
let generateSubscription: typeof import("@/lib/api/key").generateSubscription;
let isUnsubscribeKey: typeof import("@/lib/mail/unsubscribe").isUnsubscribeKey;
let unsubscribeUrl: typeof import("@/lib/mail/unsubscribe").unsubscribeUrl;

describe("e-mail and Slack", () => {
  // All test files run in one process, so everything is put back at the end
  const settings = { ...process.env };
  const realFetch = globalThis.fetch;
  const real: Record<string, unknown> = {};
  let database: Record<string, unknown>;

  before(async () => {
    // the modules read these when they are loaded
    process.env.NEXT_PUBLIC_CHAIN = "mina:devnet";
    process.env.API_SECRET = "a secret of the tests";
    process.env.BLOCKBERRY_API ??= "not used, the tests have no network";
    process.env.POSTGRES_PRISMA_URL ??= "postgresql://none:none@127.0.0.1:1/none";
    delete process.env.RATE_LIMIT_KV_URL;
    globalThis.fetch = fakeFetch;
    ({ generateApiKey, generateSubscription } = await import("@/lib/api/key"));
    ({ isUnsubscribeKey, unsubscribeUrl } = await import(
      "@/lib/mail/unsubscribe"
    ));
    const { prisma } = await import("@/lib/db");
    database = prisma as unknown as Record<string, unknown>;
    for (const [name, fake] of Object.entries(fakes)) {
      real[name] = database[name];
      database[name] = fake;
    }
  });

  after(() => {
    Object.assign(database, real);
    globalThis.fetch = realFetch;
    for (const name of Object.keys(process.env))
      if (!(name in settings)) delete process.env[name];
    Object.assign(process.env, settings);
  });

  beforeEach(() => {
    process.env.MAILGUN_API_ENDPOINT = MAILGUN;
    process.env.MAILGUN_API_SEND_KEY = "sending-key";
    process.env.SLACK_WEBHOOK_URL = SLACK;
    for (const rows of Object.values(tables)) rows.clear();
    mails = [];
    messages = [];
    mailgun = () => Response.json({ id: "1", message: "Queued. Thank you." });
    slack = () => new Response("ok");
  });

  const ask = (change: Record<string, unknown> = {}) =>
    generateApiKey({
      name: "key",
      apiKeyAddress: "",
      params: {
        "Your name": "Alex",
        "Your MINA address (B62...)": ADDRESS,
        email: "alex@example.com",
        "Your discord handle": "alex#1",
        "On what chains do you plan to use API key?": ["Mina devnet"],
        ...change,
      },
    });
  const text = (form: FormData, name: string) => String(form.get(name) ?? "");

  describe("the templates", () => {
    const site = { url: "https://example.com", network: "Mina Devnet" } as const;
    const strange = `<img src=x onerror="alert(1)"> & 'Co'`;
    const all = {
      apiKey: apiKeyMail({
        site,
        name: strange,
        address: strange,
        jwt: "the.key",
        validUntil: new Date("2027-12-29T12:00:00Z"),
      }),
      keyExists: keyExistsMail({ site, address: strange }),
      subscription: subscriptionMail({
        site,
        unsubscribeUrl: 'https://example.com/?a=1&b="2"',
      }),
    };

    for (const [name, mail] of Object.entries(all))
      it(`${name} has both forms, the network and no unsafe text`, () => {
        assert.match(mail.html, /^<!DOCTYPE html>/);
        assert.ok(!mail.html.includes("onerror=\"") && !mail.html.includes("<img src=x"));
        assert.ok(!mail.html.includes('b="2"'));
        assert.ok(!/undefined|\[object|NaN/.test(mail.html + mail.text));
        // Gmail cuts off the rest of an e-mail that is longer than 102 KB
        assert.ok(mail.html.length < 50_000);
        assert.ok(!/<(table|td|div|p|a)[^>]*>/.test(mail.text));
        assert.ok(mail.html.includes("Mina Devnet") && mail.text.includes("Mina Devnet"));
        assert.ok(mail.from.endsWith("@minatokens.com>"));
        // every table and cell that is opened is closed
        for (const tag of ["table", "tr", "td", "a", "div", "p"])
          assert.equal(
            mail.html.match(new RegExp(`<${tag}[ >]`, "g"))?.length,
            mail.html.match(new RegExp(`</${tag}>`, "g"))?.length,
            tag
          );
      });

    it("show the key and the last day in both forms", () => {
      for (const form of [all.apiKey.html, all.apiKey.text])
        assert.ok(form.includes("the.key") && form.includes("29 December 2027"));
    });

    it("only the news have the unsubscribe headers", () => {
      assert.equal(all.apiKey.headers, undefined);
      assert.equal(
        all.subscription.headers?.["List-Unsubscribe-Post"],
        "List-Unsubscribe=One-Click"
      );
    });
  });

  describe("a new API key", () => {
    it("is sent by e-mail and never to Slack", async () => {
      assert.deepEqual(await ask(), { status: 200, json: { sent: true } });
      assert.equal(mails.length, 1);
      const [{ form, authorization }] = mails;
      assert.equal(
        authorization,
        `Basic ${Buffer.from("api:sending-key").toString("base64")}`
      );
      assert.equal(text(form, "to"), "alex@example.com");
      assert.equal(text(form, "h:Reply-To"), "support@minanft.io");
      assert.deepEqual(form.getAll("h:Reply-To"), ["support@minanft.io"]);
      assert.equal(text(form, "o:tracking"), "no");
      const jwt = text(form, "text").match(/eyJ[\w.-]+/)?.[0] ?? "";
      assert.ok(text(form, "html").includes(jwt));
      const { address, name, email, exp = 0 } = decodeJwt(jwt);
      assert.deepEqual([address, name, email], [ADDRESS, "Alex", "alex@example.com"]);
      const days = (exp * 1000 - Date.now()) / 86_400_000;
      assert.ok(days > 364 && days < 367);
      assert.equal(messages.length, 1);
      assert.equal(messages[0].title, "Devnet: API key generated for Alex");
      assert.match(messages[0].text, /\*Delivery:\* sent/);
      assert.ok(!messages[0].text.includes(jwt));
    });

    for (const [problem, answer, expected] of [
      ["refuses", () => Response.json({ message: "alex@example.com is not allowed" }, { status: 403 }), /NOT sent\. Mailgun answered 403: the recipient is not allowed/],
      ["is over its limit", () => new Response("too many", { status: 429 }), /NOT sent\. Mailgun answered 429/],
      ["is down", () => { throw new TypeError("fetch failed"); }, /NOT sent\. Mailgun could not be reached/],
    ] as [string, () => Response, RegExp][])
      it(`is reported as not sent if Mailgun ${problem}`, async () => {
        mailgun = answer;
        const { status } = await ask();
        assert.equal(status, 503);
        assert.equal(messages[0].title, "Devnet: API key NOT delivered to Alex");
        assert.match(messages[0].text, expected);
        // the same person can ask again
        mailgun = () => Response.json({});
        assert.equal((await ask()).status, 200);
      });

    it("does not need Slack", async () => {
      slack = () => new Response("no_service", { status: 404 });
      assert.equal((await ask()).status, 200);
      slack = () => { throw new TypeError("fetch failed"); };
      assert.equal((await ask()).status, 200);
      delete process.env.SLACK_WEBHOOK_URL;
      assert.equal((await ask()).status, 200);
      assert.equal(mails.length, 3);
    });

    it("tells Slack also without the settings of Mailgun", async () => {
      delete process.env.MAILGUN_API_SEND_KEY;
      assert.equal((await ask()).status, 503);
      assert.match(messages[0].text, /Mailgun is not configured/);
    });

    it("is not created for another email of the same address", async () => {
      await ask();
      const answer = await ask({ email: "other@example.com" });
      assert.deepEqual(answer, { status: 400, json: { error: "Key already exists" } });
      assert.equal(mails.length, 2);
      assert.equal(text(mails[1].form, "to"), "other@example.com");
      // the new person must not learn the first email
      assert.ok(!text(mails[1].form, "html").includes("alex@example.com"));
      assert.ok(!/eyJ/.test(text(mails[1].form, "html")));
      assert.match(messages[1].text, /\*Email of the existing key:\* alex@example\.com/);
    });

    it("does not depend on capital letters in the email", async () => {
      await ask();
      assert.equal((await ask({ email: "Alex@Example.COM" })).status, 200);
      assert.equal(text(mails[1].form, "to"), "alex@example.com");
      // an older entry
      tables.aPIKey.set(ADDRESS, { email: "Alex@example.com" });
      assert.equal((await ask()).status, 200);
      assert.equal((await ask({ email: "alexx@example.com" })).status, 400);
    });

    it("is refused for a blocked email in any case, but not for a similar one", async () => {
      tables.emailBlacklist.set("Bad_One@example.com", {});
      for (const email of ["bad_one@example.com", "BAD_ONE@example.com"])
        assert.equal((await ask({ email })).status, 400, email);
      tables.emailBlacklist.clear();
      tables.emailBlacklist.set("badxone@example.com", {});
      assert.equal((await ask({ email: "bad_one@example.com" })).status, 200);
    });

    it("is refused for blocked people and wrong values, without an e-mail", async () => {
      tables.emailBlacklist.set("alex@example.com", {});
      assert.equal((await ask()).status, 400);
      assert.match(messages[0].text, /\*Reason:\* the email is blacklisted/);
      for (const email of [undefined, "", "a", "a@b", "a@b.com, c@d.com", "a@b.com\nBcc: c@d.com", ["a@b.com"], `${"a".repeat(300)}@b.com`])
        assert.equal((await ask({ email })).status, 400, String(email));
      assert.equal(mails.length, 0);
    });
  });

  describe("Slack messages", () => {
    it("cannot call the channel and are never too long", async () => {
      await ask({
        "Your name": `<!channel> ${"n".repeat(300)}`,
        "What features do you want us to add to MinaTokens Custom Token Launchpad?":
          "<!here> <https://example.com|link> & ".repeat(300),
      });
      const [{ title, text }] = messages;
      assert.ok(title.length <= 150 && text.length <= 3000);
      assert.ok(!/[<>]/.test(text));
      assert.match(text, /&lt;!here&gt;/);
    });
  });

  describe("a subscription", () => {
    it("sends one e-mail with a link that works, and nothing the second time", async () => {
      assert.equal((await generateSubscription("a+b@example.com")).status, 200);
      assert.equal((await generateSubscription("a+b@example.com")).status, 200);
      assert.equal(mails.length, 1);
      const link = text(mails[0].form, "h:List-Unsubscribe").slice(1, -1);
      assert.ok(text(mails[0].form, "text").includes(link));
      const query = new URL(link).searchParams;
      assert.equal(query.get("email"), "a+b@example.com");
      assert.ok(isUnsubscribeKey("a+b@example.com", query.get("key") ?? ""));
      assert.deepEqual(messages.map((m) => m.title), [
        "Devnet: Subscription to MinaTokens news",
        "Devnet: Subscription to MinaTokens news (repeated)",
      ]);
    });

    it("knows an address in any case", async () => {
      tables.emailSubscriptions.set("Old@example.com", { subscribed: false });
      await generateSubscription("OLD@Example.com");
      assert.deepEqual([...tables.emailSubscriptions.keys()], ["Old@example.com"]);
      assert.equal(tables.emailSubscriptions.get("Old@example.com")?.subscribed, true);
      assert.equal(mails.length, 0);
      tables.emailBlacklist.set("Bad@example.com", {});
      assert.equal((await generateSubscription("bad@example.com")).status, 400);
    });

    it("is saved also if the e-mail fails", async () => {
      mailgun = () => new Response("", { status: 500 });
      assert.equal((await generateSubscription("c@example.com")).status, 200);
      assert.ok(tables.emailSubscriptions.has("c@example.com"));
      assert.match(messages[0].text, /NOT sent\. Mailgun answered 500/);
    });

    it("starts again after unsubscribing", async () => {
      tables.emailSubscriptions.set("d@example.com", { subscribed: false });
      await generateSubscription("d@example.com");
      assert.equal(tables.emailSubscriptions.get("d@example.com")?.subscribed, true);
      assert.equal(mails.length, 0);
    });

    it("leaves e-mails for the API keys: at most 50 news e-mails in a day", async () => {
      // two were counted by the tests above
      for (let i = 0; i < 60; i++) await generateSubscription(`n${i}@example.com`);
      assert.equal(mails.length, 48);
      assert.equal(tables.emailSubscriptions.size, 60);
      assert.match(messages.at(-1)?.text ?? "", /Too many news e-mails today/);
      assert.equal((await ask()).status, 200);
      assert.equal(mails.length, 49);
    });
  });

  describe("the key of the unsubscribe link", () => {
    it("fits only this address", () => {
      const key = new URL(unsubscribeUrl("a@example.com")).searchParams.get("key") ?? "";
      assert.ok(isUnsubscribeKey("a@example.com", key));
      for (const [email, wrong] of [["b@example.com", key], ["A@example.com", key], ["a@example.com", ""], ["a@example.com", `${key}A`], ["a@example.com", key.toLowerCase()]])
        assert.ok(!isUnsubscribeKey(email, wrong), `${email} ${wrong}`);
      assert.ok(!hasPrivateKey(key));
    });
  });

  describe("support address and Reply-To header", () => {
    it("uses support@minanft.io everywhere in src/ and never silvana.one", () => {
      assert.equal(SUPPORT, "support@minanft.io");
      const srcDir = path.join(process.cwd(), "src");
      const stack = [srcDir];
      const matches: string[] = [];
      while (stack.length > 0) {
        const dir = stack.pop()!;
        for (const entry of readdirSync(dir, { withFileTypes: true })) {
          const full = path.join(dir, entry.name);
          if (entry.isDirectory()) {
            stack.push(full);
          } else if (/\.(ts|tsx|js|jsx|md)$/.test(entry.name)) {
            const content = readFileSync(full, "utf8");
            if (/silvana\.one/i.test(content)) {
              matches.push(path.relative(process.cwd(), full));
            }
          }
        }
      }
      assert.deepEqual(matches, []);
    });

    it("sends a single h:Reply-To header when a mail overrides Reply-To", async () => {
      const { sendMail } = await import("@/lib/mail/send");
      const mail = {
        ...keyExistsMail({
          site: { url: "https://devnet.minatokens.com", network: "Mina Devnet" },
          address: ADDRESS,
        }),
        headers: { "Reply-To": "creator@example.com" },
      };
      const result = await sendMail(SUPPORT, mail);
      assert.deepEqual(result, { sent: true });
      assert.equal(mails.length, 1);
      assert.deepEqual(mails[0].form.getAll("h:Reply-To"), [
        "creator@example.com",
      ]);
    });
  });
});
