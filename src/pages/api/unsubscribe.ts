import type { NextApiRequest, NextApiResponse } from "next";
import { clientIpKey } from "@/lib/client-ip";
import { prisma } from "@/lib/db";
import { escapeHtml } from "@/lib/html";
import { SUPPORT } from "@/lib/mail/templates";
import { isUnsubscribeKey } from "@/lib/mail/unsubscribe";
import { rateLimit } from "@/lib/rate-limit";
import { log } from "@/lib/server-log";

const LIMIT = { name: "unsubscribe", points: 30, duration: 60 * 60 };

function page(title: string, body: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex">
<title>${title} | MinaTokens</title>
<style>
  :root { color-scheme: light dark; }
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #F5F8FA; color: #5A5D79; font: 16px/1.6 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; }
  main { box-sizing: border-box; width: min(100% - 32px, 480px); padding: 32px; border: 1px solid #E7E8EC; border-radius: 16px; background: #FFF; overflow-wrap: anywhere; }
  h1 { margin: 0 0 12px; font-size: 24px; line-height: 1.3; color: #131740; }
  p { margin: 0 0 20px; }
  p:last-child { margin: 0; }
  a { color: #7444FF; }
  button { padding: 12px 28px; border: 0; border-radius: 999px; background: #7444FF; color: #FFF; font: inherit; font-weight: 600; cursor: pointer; }
  button:hover { background: #8358FF; }
  @media (prefers-color-scheme: dark) {
    body { background: #0D102D; color: #C4C5CF; }
    main { background: #131740; border-color: #363A5D; }
    h1 { color: #FFF; }
    a { color: #B9A0FF; }
  }
</style>
</head>
<body><main><h1>${title}</h1>${body}</main></body>
</html>`;
}

const HOME = `<p><a href="/">Go to MinaTokens</a></p>`;
const HELP = `<p>Write to <a href="mailto:${SUPPORT}">${SUPPORT}</a>, and we will remove your address.</p>`;

/**
 * The link at the end of the news e-mails. Opening it only shows a button,
 * because mail scanners open every link. The button sends the same address as
 * POST, and so does the "Unsubscribe" of Gmail and others (RFC 8058).
 */
export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  const send = (status: number, title: string, body: string) => {
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    // the address of this page contains an email address
    res.setHeader("Referrer-Policy", "no-referrer");
    res.status(status).send(page(title, body));
  };

  if (req.method !== "GET" && req.method !== "HEAD" && req.method !== "POST") {
    res.setHeader("Allow", ["GET", "HEAD", "POST"]);
    return res.status(405).end();
  }
  const caller = clientIpKey((name) => req.headers[name]?.toString());
  if (await rateLimit(LIMIT, caller))
    return send(429, "Too many requests", "<p>Please try again later.</p>");

  const { email, key } = req.query;
  try {
    if (
      typeof email !== "string" ||
      typeof key !== "string" ||
      !isUnsubscribeKey(email, key)
    )
      return send(400, "This link does not work", HELP);
    if (req.method !== "POST")
      return send(
        200,
        "Unsubscribe from the news?",
        `<p>We will not send any more news to <strong>${escapeHtml(email)}</strong>.</p><form method="post"><button type="submit">Unsubscribe</button></form>`
      );
    await prisma.emailSubscriptions.updateMany({
      where: { email },
      data: { subscribed: false },
    });
    return send(
      200,
      "You are unsubscribed",
      `<p><strong>${escapeHtml(email)}</strong> will not get any more news.</p>${HOME}`
    );
  } catch (error) {
    log.error("unsubscribe", { error });
    return send(500, "That did not work", HELP);
  } finally {
    await log.flush();
  }
}
