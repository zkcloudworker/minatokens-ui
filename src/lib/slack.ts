import "server-only";
import { getChain } from "@/lib/chain";
import { log as logtail } from "@/lib/server-log";

const log = logtail.with({ service: "slack", chain: getChain() });

const TIMEOUT = 10_000;
/** Slack refuses the whole message if a part of it is longer: a title 150 characters, a text 3000. */
const MAX_TITLE = 150;
const MAX_TEXT = 3000;
const MAX_VALUE = 500;

const cut = (text: string, length: number) =>
  text.length > length ? `${text.slice(0, length - 1)}…` : text;

/** Without this, a name like <!channel> would call everybody in the channel. */
const escapeSlack = (text: string) =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

/**
 * Tells the team about something. Never throws and never stops the caller,
 * because the visitor should not notice a problem with Slack.
 */
export async function notifySlack(
  title: string,
  facts: Record<string, string | undefined>
): Promise<boolean> {
  const url = process.env.SLACK_WEBHOOK_URL;
  if (!url) {
    log.error("SLACK_WEBHOOK_URL is not set", { title });
    return false;
  }
  const network = getChain() === "mina:mainnet" ? "Mainnet" : "Devnet";
  const header = cut(`${network}: ${title.replace(/\s+/g, " ")}`, MAX_TITLE);
  const lines = Object.entries(facts)
    .filter(([, value]) => value)
    .map(
      ([name, value = ""]) => `*${name}:* ${escapeSlack(cut(value.trim(), MAX_VALUE))}`
    );
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        text: escapeSlack(header),
        blocks: [
          {
            type: "header",
            text: { type: "plain_text", text: header, emoji: false },
          },
          {
            type: "section",
            text: { type: "mrkdwn", text: cut(lines.join("\n"), MAX_TEXT) || "-" },
          },
        ],
      }),
      signal: AbortSignal.timeout(TIMEOUT),
    });
    const answer = (await response.text()).slice(0, 200);
    if (!response.ok)
      log.error("Slack refused a message", { status: response.status, answer });
    return response.ok;
  } catch (error) {
    // the error itself could contain the address of the webhook, which is secret
    log.error("Slack could not be reached", {
      problem: error instanceof Error ? error.name : "unknown",
    });
    return false;
  }
}
