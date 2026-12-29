import "server-only";
import { ApiName, ApiResponse } from "./api-types";
import { prisma } from "@/lib/db";
import { SignJWT } from "jose";
import { checkAddress } from "./utils/address";
import { getBlockberryScamInfo } from "../blockberry-tokens";
import { log as logtail } from "@/lib/server-log";
import { getChain } from "@/lib/chain";
import { type MailResult, mailSite, sendMail } from "@/lib/mail/send";
import {
  apiKeyMail,
  keyExistsMail,
  subscriptionMail,
} from "@/lib/mail/templates";
import { unsubscribeUrl } from "@/lib/mail/unsubscribe";
import { rateLimit } from "@/lib/rate-limit";
import { notifySlack } from "@/lib/slack";
const chain = getChain();
const log = logtail.with({
  service: "api",
  function: "key",
  chain,
});

const DAY = 24 * 60 * 60;
/** Mailgun sends a limited number of e-mails a day. The news must leave enough of them for the API keys. */
const NEWS_MAILS = { name: "news-mails", points: 50, duration: DAY };

export interface KeyParams {
  address: string;
  email: string;
  name: string;
  discord?: string;
  features?: string;
  chains?: string[];
}

export interface KeyResponse {
  sent: boolean;
}

/** What Slack shows about a request. */
function requestFacts(params: KeyParams): Record<string, string | undefined> {
  const { address, email, name, discord, features, chains } = params;
  return {
    Name: name,
    Address: address,
    Email: email,
    Discord: discord,
    "Features requested": features,
    "Chains requested": chains?.join(", "),
  };
}

const mailStatus = (result: MailResult) =>
  result.sent ? "sent" : `NOT sent. ${result.problem}`;

export async function generateApiKey(props: {
  params: Record<string, any>;
  name: ApiName;
  apiKeyAddress: string;
}): Promise<ApiResponse<KeyResponse>> {
  const params = parseFormData(props.params);
  const { address, email, name, discord } = params;
  try {
    if (!process.env.API_SECRET) {
      return {
        status: 500,
        json: { error: "Internal server error (env not set)" },
      };
    }
    if (!address || !checkAddress(address)) {
      return {
        status: 400,
        json: { error: "Invalid address" },
      };
    }
    if (!validateEmail(email)) {
      return {
        status: 400,
        json: { error: "Invalid email" },
      };
    }
    if (!name) {
      return {
        status: 400,
        json: { error: "Missing name" },
      };
    }

    const refuse = async (
      reason: string,
      error: string
    ): Promise<ApiResponse<KeyResponse>> => {
      await notifySlack(`API key refused for ${name}`, {
        Reason: reason,
        ...requestFacts(params),
      });
      return { status: 400, json: { error } };
    };

    const addressBlacklist = await prisma.addressBlacklist.findUnique({
      where: { address },
    });
    if (addressBlacklist)
      return refuse("the address is blacklisted", "Address is blacklisted");
    if (await isEmailBlacklisted(email))
      return refuse("the email is blacklisted", "Email is blacklisted");
    if (discord) {
      const discordBlacklist = await prisma.discordBlacklist.findUnique({
        where: { discord },
      });
      if (discordBlacklist)
        return refuse("the discord is blacklisted", "Discord is blacklisted");
    }
    const blockberryScamInfo = await getBlockberryScamInfo({ address });
    if (blockberryScamInfo && blockberryScamInfo.length > 0)
      return refuse("Blockberry lists a scam address", "Address is a scam");

    const key = await prisma.aPIKey.findUnique({
      where: { address },
    });
    if (key && normalEmail(key.email) !== email) {
      const mail = await sendMail(
        email,
        keyExistsMail({ site: mailSite(), address })
      );
      await notifySlack(`API key not created for ${name}, it already exists`, {
        ...requestFacts(params),
        "Email of the existing key": key.email,
        "Discord of the existing key": key.discord ?? undefined,
        "E-mail about it": mailStatus(mail),
      });
      return {
        status: 400,
        json: { error: "Key already exists" },
      };
    }
    await prisma.aPIKey.upsert({
      where: { address },
      update: {
        email,
        name,
        discord,
      },
      create: {
        address,
        email,
        name,
        discord,
        chains: {
          create: [
            {
              chain: "mina_devnet",
              activated: true,
            },
            {
              chain: "mina_mainnet",
              activated: false,
            },
          ],
        },
      },
    });
    await prisma.aPIKeyHistory.create({
      data: {
        address,
        email,
        discord,
      },
    });
    const validUntil = new Date();
    validUntil.setUTCFullYear(validUntil.getUTCFullYear() + 1);
    const jwt = await generateJWT({ address, name, email, validUntil });
    const mail = await sendMail(
      email,
      apiKeyMail({ site: mailSite(), name, address, jwt, validUntil })
    );
    await notifySlack(
      mail.sent
        ? `API key generated for ${name}`
        : `API key NOT delivered to ${name}`,
      { ...requestFacts(params), Delivery: mailStatus(mail) }
    );
    // The same request works again later, because the address and the email fit
    if (!mail.sent)
      return {
        status: 503,
        json: {
          error: "The email with the key could not be sent, try again later",
        },
      };

    return {
      status: 200,
      json: { sent: true },
    };
  } catch (error) {
    log.error("generateApiKey catch", { error });
    return {
      status: 500,
      json: { error: "Internal server error" },
    };
  }
}

export interface SubscriptionResponse {
  status: "success";
}

export async function generateSubscription(
  address: string
): Promise<ApiResponse<SubscriptionResponse>> {
  const email = normalEmail(address);
  try {
    if (!email) {
      return {
        status: 400,
        json: { error: "Missing email" },
      };
    }

    if (!validateEmail(email)) {
      return {
        status: 400,
        json: { error: "Invalid email" },
      };
    }

    if (await isEmailBlacklisted(email)) {
      await notifySlack("Subscription refused", {
        Email: email,
        Reason: "the email is blacklisted",
      });
      return {
        status: 400,
        json: { error: "Email is not accepted" },
      };
    }

    const similar = await prisma.emailSubscriptions.findMany({
      where: anyCase(email),
    });
    const existing = similar.find((row) => normalEmail(row.email) === email);
    await prisma.emailSubscriptions.upsert({
      where: { email: existing?.email ?? email },
      update: { subscribed: true },
      create: { email },
    });

    // The address is saved, so the visitor sees success also without the e-mail.
    // Only a new address gets one: nobody can fill the mailbox of somebody else.
    let mail = "none, the address is not new";
    if (!existing)
      mail = (await rateLimit(NEWS_MAILS, "everyone"))
        ? "NOT sent. Too many news e-mails today"
        : mailStatus(
            await sendMail(
              email,
              subscriptionMail({
                site: mailSite(),
                unsubscribeUrl: unsubscribeUrl(email),
              })
            )
          );
    await notifySlack(
      `Subscription to MinaTokens news${existing ? " (repeated)" : ""}`,
      { Email: email, Delivery: mail }
    );

    return {
      status: 200,
      json: { status: "success" },
    };
  } catch (error) {
    log.error("generateSubscription catch", { error });
    return {
      status: 500,
      json: { error: "Internal server error" },
    };
  }
}

/** Alex@Example.com and alex@example.com are the same mailbox. */
function normalEmail(email: string): string {
  return typeof email === "string" ? email.toLowerCase() : email;
}

/**
 * Finds older entries with capital letters too. The database reads "_" and "%"
 * in the address as placeholders, so the result must be compared again.
 */
const anyCase = (email: string) => ({
  email: { equals: email, mode: "insensitive" as const },
});

async function isEmailBlacklisted(email: string): Promise<boolean> {
  const similar = await prisma.emailBlacklist.findMany({
    where: anyCase(email),
  });
  return similar.some((row) => normalEmail(row.email) === email);
}

function validateEmail(email: unknown): email is string {
  const regex = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
  return typeof email === "string" && email.length <= 255 && regex.test(email);
}

async function generateJWT(params: {
  address: string;
  name: string;
  email: string;
  validUntil: Date;
}): Promise<string> {
  const { address, name, email, validUntil } = params;

  const secret = new TextEncoder().encode(process.env.API_SECRET);

  const jwt = await new SignJWT({
    address,
    name,
    email,
  })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setIssuedAt()
    .setIssuer("minatokens.com")
    .setExpirationTime(validUntil)
    .sign(secret);

  return jwt;
}

/*
{
  'Your name': 'name',
  'Your MINA address (B62...)': 'B62qrmxBQZp7czXnBjqXtqzdMTr9oh3gjFUwVwjmUgMi9kMmLh2Fn6G',
  'On what chains do you plan to use API key?': [ 'Mina devnet', 'Mina mainnet' ],
  'What features do you want us to add to MinaTokens Custom Token Launchpad?': 'features\n123',
  'Your discord handle': 'discord'
}
*/

function parseFormData(formData: Record<string, any>): KeyParams {
  const params: KeyParams = {
    address: formData["Your MINA address (B62...)"] as string,
    email: normalEmail(formData["email"]),
    name: formData["Your name"] as string,
    discord: formData["Your discord handle"] as string | undefined,
    features: formData[
      "What features do you want us to add to MinaTokens Custom Token Launchpad?"
    ] as string,
    chains: formData["On what chains do you plan to use API key?"] as
      | string[]
      | undefined,
  };
  return params;
}
