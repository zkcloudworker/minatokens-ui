import "server-only";
import { getChain } from "@/lib/chain";
import { getClassicCreatorCollections } from "@/lib/classic-creators";
import {
  CLASSIC_MIGRATION_ACTION,
  checkCmsSignature,
} from "@/lib/cms-signature";
import { classicMigrationRequestMail } from "@/lib/mail/classic-migration";
import { type MailResult, mailSite, sendMail } from "@/lib/mail/send";
import { SUPPORT } from "@/lib/mail/templates";
import { rateLimit } from "@/lib/rate-limit";
import { log as logtail } from "@/lib/server-log";
import { notifySlack } from "@/lib/slack";
import type { ApiName, ApiResponse } from "../api-types";

const HOUR = 60 * 60;
const DAY = 24 * HOUR;
const CREATOR_LIMIT = {
  name: "classic-migration-creator",
  points: 5,
  duration: HOUR,
};
const MIGRATION_MAILS = {
  name: "classic-migration-mails",
  points: 20,
  duration: DAY,
};

const MAX_SIGNATURE_LENGTH = 4096;
const MAX_EMAIL_LENGTH = 254;
const MAX_HANDLE_LENGTH = 100;
const EMAIL_RE =
  /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$/;

function hasControlChars(text: string): boolean {
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) return true;
  }
  return false;
}

export interface ClassicMigrationRequestParams {
  signature: string;
}

export interface ClassicMigrationRequestResponse {
  submitted: true;
  note?: string;
}

function parseOptionalContact(
  value: unknown,
  maxLength: number,
  label: "email" | "discord" | "telegram"
): { ok: true; value: string } | { ok: false; error: string } {
  if (value === undefined || value === null) return { ok: true, value: "" };
  if (typeof value !== "string") {
    return { ok: false, error: `Invalid ${label} field` };
  }
  const trimmed = value.trim();
  if (!trimmed) return { ok: true, value: "" };
  if (hasControlChars(trimmed)) {
    return { ok: false, error: `Invalid ${label} format` };
  }
  if (trimmed.length > maxLength) {
    return { ok: false, error: `${label} is too long` };
  }
  if (label === "email" && !EMAIL_RE.test(trimmed)) {
    return { ok: false, error: "Invalid email address" };
  }
  return { ok: true, value: trimmed };
}

/**
 * Verifies a classic collection creator's signed migration inquiry and delivers
 * it to support@minanft.io and Slack concurrently via `Promise.all`.
 *
 * Never logs or places contact fields, signatures, or CLASSIC_CREATORS in logs
 * or error responses (which are saved in APIKeyCalls).
 */
export async function requestClassicMigration(props: {
  params: ClassicMigrationRequestParams;
  name: ApiName;
  apiKeyAddress: string;
}): Promise<ApiResponse<ClassicMigrationRequestResponse>> {
  const chain = getChain();
  const log = logtail.with({ service: "classic-migration", chain });

  const signature = props.params?.signature;
  if (typeof signature !== "string" || signature.length > MAX_SIGNATURE_LENGTH) {
    return { status: 400, json: { error: "Invalid signature" } };
  }

  const checked = checkCmsSignature({
    signature,
    chain,
    action: CLASSIC_MIGRATION_ACTION,
  });
  if (!checked.ok) {
    return { status: 401, json: { error: checked.error } };
  }

  if (checked.data.chain !== chain) {
    return { status: 400, json: { error: "Signature network mismatch" } };
  }
  if (checked.data.creatorAddress !== checked.publicKey) {
    return { status: 400, json: { error: "Signer address mismatch" } };
  }

  // Always take collection names strictly from this server's CLASSIC_CREATORS setting
  const collections = getClassicCreatorCollections(checked.publicKey);
  if (collections.length === 0) {
    return {
      status: 403,
      json: { error: "This wallet is not listed as a classic collection creator" },
    };
  }

  const emailRes = parseOptionalContact(
    checked.data.email,
    MAX_EMAIL_LENGTH,
    "email"
  );
  if (!emailRes.ok) return { status: 400, json: { error: emailRes.error } };
  const discordRes = parseOptionalContact(
    checked.data.discord,
    MAX_HANDLE_LENGTH,
    "discord"
  );
  if (!discordRes.ok) return { status: 400, json: { error: discordRes.error } };
  const telegramRes = parseOptionalContact(
    checked.data.telegram,
    MAX_HANDLE_LENGTH,
    "telegram"
  );
  if (!telegramRes.ok)
    return { status: 400, json: { error: telegramRes.error } };

  const email = emailRes.value || undefined;
  const discord = discordRes.value || undefined;
  const telegram = telegramRes.value || undefined;
  if (!email && !discord && !telegram) {
    return {
      status: 400,
      json: { error: "Enter at least one contact method (email, Discord, or Telegram)" },
    };
  }

  if (await rateLimit(CREATOR_LIMIT, checked.publicKey)) {
    return {
      status: 429,
      json: { error: "Too many migration requests. Please try again later." },
    };
  }

  const site = mailSite();
  const isMultiple = collections.length > 1;
  const collectionLabel = isMultiple ? "Collections" : "Collection";
  const slackTitle = isMultiple
    ? `Classic MinaNFT migration request (${collections.length} collections)`
    : `Classic MinaNFT migration request: ${collections[0]}`;

  const sendMailTask = async (): Promise<MailResult> => {
    if (await rateLimit(MIGRATION_MAILS, "everyone")) {
      return { sent: false, problem: "Daily migration e-mail limit reached" };
    }
    return sendMail(
      SUPPORT,
      classicMigrationRequestMail({
        site,
        creatorAddress: checked.publicKey,
        collections,
        email,
        discord,
        telegram,
      })
    );
  };

  const sendSlackTask = (): Promise<boolean> =>
    notifySlack(slackTitle, {
      "Site network": site.network,
      Creator: checked.publicKey,
      [collectionLabel]: collections.join(", "),
      Email: email,
      Discord: discord,
      Telegram: telegram,
    });

  // B4: Send e-mail and Slack concurrently
  const [mailResult, slackSent] = await Promise.all([
    sendMailTask(),
    sendSlackTask(),
  ]);

  if (!mailResult.sent && !slackSent) {
    log.error("Classic migration delivery failed on both channels", {
      creatorAddress: checked.publicKey,
      collectionCount: collections.length,
    });
    return {
      status: 503,
      json: {
        error: `Could not deliver the request. Please write to ${SUPPORT}.`,
      },
    };
  }

  if (!mailResult.sent) {
    log.error("Classic migration e-mail failed while Slack succeeded", {
      creatorAddress: checked.publicKey,
      collectionCount: collections.length,
      problem: mailResult.problem,
    });
    // Notify Slack briefly without exposing contact data again
    void notifySlack("Classic migration e-mail was NOT sent", {
      "Site network": site.network,
      Creator: checked.publicKey,
      Problem: mailResult.problem,
    });
  }

  if (!slackSent) {
    log.error("Classic migration Slack notification failed while e-mail succeeded", {
      creatorAddress: checked.publicKey,
      collectionCount: collections.length,
    });
  }

  return {
    status: 200,
    json: { submitted: true },
  };
}
