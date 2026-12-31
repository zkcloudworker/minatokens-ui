import "server-only";
import { getChain, getLaunchpadUrl } from "@/lib/chain";
import { log as logtail } from "@/lib/server-log";
import { type Mail, type MailSite, SUPPORT } from "./templates";

const log = logtail.with({ service: "mail", chain: getChain() });

const TIMEOUT = 10_000;

export function mailSite(): MailSite {
  return {
    url: getLaunchpadUrl(),
    network: getChain() === "mina:mainnet" ? "Mina Mainnet" : "Mina Devnet",
  };
}

/** `problem` is for the log and for Slack, not for the visitor. */
export type MailResult = { sent: true } | { sent: false; problem: string };

/** Gives one e-mail to Mailgun. Never throws: the caller decides what a failure means. */
export async function sendMail(to: string, mail: Mail): Promise<MailResult> {
  const problem = await send(to, mail).catch((error: unknown) =>
    error instanceof Error && error.name === "TimeoutError"
      ? "Mailgun did not answer in time"
      : "Mailgun could not be reached"
  );
  if (problem === undefined) return { sent: true };
  log.error("E-mail was not sent", { subject: mail.subject, problem });
  return { sent: false, problem };
}

async function send(to: string, mail: Mail): Promise<string | undefined> {
  const { MAILGUN_API_ENDPOINT: endpoint, MAILGUN_API_SEND_KEY: key } =
    process.env;
  if (!endpoint || !key) return "Mailgun is not configured";
  const form = new FormData();
  form.append("from", mail.from);
  form.append("to", to);
  form.append("subject", mail.subject);
  form.append("html", mail.html);
  form.append("text", mail.text);
  // Otherwise Mailgun could replace the links and add an invisible image
  form.append("o:tracking", "no");
  const headers = { "Reply-To": SUPPORT, ...mail.headers };
  for (const [name, value] of Object.entries(headers))
    form.append(`h:${name}`, value);
  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      Authorization: `Basic ${Buffer.from(`api:${key}`).toString("base64")}`,
    },
    body: form,
    signal: AbortSignal.timeout(TIMEOUT),
  });
  const answer = await response.text();
  if (response.ok) return undefined;
  let message = "";
  try {
    message = String(JSON.parse(answer).message ?? "");
  } catch {
    // not JSON: the status says enough
  }
  return `Mailgun answered ${response.status}${message ? `: ${message.replaceAll(to, "the recipient").slice(0, 200)}` : ""}`;
}
