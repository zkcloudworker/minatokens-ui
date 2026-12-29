import { escapeHtml } from "../html";

/**
 * The e-mails of the site. `npm run mail:preview` shows them with sample data.
 *
 * Many e-mail programs support only old HTML: tables, and styles inside of the
 * tags. The style sheet adds the dark mode and small screens where possible.
 */
export interface Mail {
  from: string;
  subject: string;
  html: string;
  text: string;
  headers?: Record<string, string>;
}

/** The site that sends the e-mail. */
export interface MailSite {
  url: string;
  network: "Mina Devnet" | "Mina Mainnet";
}

export const SUPPORT = "support@silvana.one";
const DOCS = "https://docs.minatokens.com";
const FROM_API = "MinaTokens API <api@minatokens.com>";
const FROM_NEWS = "MinaTokens <news@minatokens.com>";

const FONT =
  "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const MONO = "ui-monospace,SFMono-Regular,Menlo,Consolas,monospace";

const STYLE = `
  :root { color-scheme: light dark; supported-color-schemes: light dark; }
  a { color: #7444FF; }
  @media (max-width: 480px) {
    .pad { padding-left: 24px !important; padding-right: 24px !important; }
    .outer { padding: 0 !important; }
    .card { border-radius: 0 !important; border-left: 0 !important; border-right: 0 !important; }
    h1 { font-size: 22px !important; }
  }
  @media (prefers-color-scheme: dark) {
    body, .page { background-color: #0D102D !important; }
    .card { background-color: #131740 !important; border-color: #363A5D !important; }
    .strong, h1 { color: #FFFFFF !important; }
    .body { color: #C4C5CF !important; }
    .soft { color: #A1A2B3 !important; }
    .box { background-color: #0D102D !important; border-color: #363A5D !important; color: #E7E8EC !important; }
    .line { border-color: #363A5D !important; }
    a { color: #B9A0FF !important; }
    a.button { color: #FFFFFF !important; }
  }`;

/** One part of an e-mail, for both forms of it. The HTML is ready, all values in it are escaped. */
interface Part {
  html: string;
  text: string;
}

const paragraph = (html: string, text: string): Part => ({
  html: `<p class="body" style="margin:0 0 16px;font-size:16px;line-height:1.6;color:#5A5D79">${html}</p>`,
  text,
});

const heading = (text: string): Part => ({
  html: `<p class="strong" style="margin:24px 0 8px;font-size:16px;line-height:1.5;font-weight:600;color:#131740">${escapeHtml(text)}</p>`,
  text: text.toUpperCase(),
});

const code = (text: string): Part => ({
  html: `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="table-layout:fixed;margin:0 0 16px"><tr><td class="box" style="padding:16px;border:1px solid #E7E8EC;border-radius:10px;background-color:#F5F8FA;font-family:${MONO};font-size:13px;line-height:1.6;color:#131740;word-break:break-all;overflow-wrap:anywhere">${escapeHtml(text).replaceAll("\n", "<br>")}</td></tr></table>`,
  text,
});

const facts = (rows: [string, string][]): Part => ({
  html: `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 16px">${rows
    .map(
      ([name, value]) =>
        `<tr><td class="soft line" valign="top" style="padding:10px 16px 10px 0;border-bottom:1px solid #E7E8EC;font-size:13px;line-height:1.5;color:#7D7F96;white-space:nowrap">${escapeHtml(name)}</td><td class="strong line" style="padding:10px 0;border-bottom:1px solid #E7E8EC;font-size:13px;line-height:1.5;color:#131740;word-break:break-all">${escapeHtml(value)}</td></tr>`
    )
    .join("")}</table>`,
  text: rows.map(([name, value]) => `${name}: ${value}`).join("\n"),
});

const button = (label: string, url: string): Part => ({
  html: `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 24px"><tr><td style="border-radius:999px;background-color:#7444FF"><a class="button" href="${escapeHtml(url)}" style="display:inline-block;padding:12px 28px;font-size:16px;line-height:1.5;font-weight:600;color:#FFFFFF;text-decoration:none">${escapeHtml(label)}</a></td></tr></table>`,
  text: `${label}: ${url}`,
});

const link = (label: string, url: string): string =>
  `<a href="${escapeHtml(url)}">${escapeHtml(label)}</a>`;

const helpLine = (): Part =>
  paragraph(
    `Do you need help? Reply to this email or write to ${link(SUPPORT, `mailto:${SUPPORT}`)}.`,
    `Do you need help? Reply to this email or write to ${SUPPORT}.`
  );

/** The frame that all e-mails share. `preheader` is the text that a mailbox shows after the subject. */
function page(params: {
  site: MailSite;
  title: string;
  preheader: string;
  parts: Part[];
  footer: Part;
}): { html: string; text: string } {
  const { site, title, preheader, parts, footer } = params;
  const url = escapeHtml(site.url);
  const host = site.url.replace(/^https?:\/\//, "");
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>${escapeHtml(title)}</title>
<style>${STYLE}
</style>
</head>
<body style="margin:0;padding:0;background-color:#F5F8FA;-webkit-text-size-adjust:100%">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${escapeHtml(preheader)}</div>
<table role="presentation" class="page" width="100%" cellpadding="0" cellspacing="0" style="background-color:#F5F8FA;font-family:${FONT}">
<tr><td class="outer" align="center" style="padding:32px 16px">
<table role="presentation" class="card" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background-color:#FFFFFF;border:1px solid #E7E8EC;border-radius:16px">
<tr><td class="pad" style="padding:32px 40px 0">
<table role="presentation" cellpadding="0" cellspacing="0"><tr>
<td><a href="${url}"><img src="${url}/img/zkCloudWorker-logo.png" width="48" height="48" alt="" style="display:block;border:0"></a></td>
<td class="strong" style="padding-left:8px;font-size:18px;font-weight:600;color:#131740">MinaTokens</td>
</tr></table>
</td></tr>
<tr><td class="pad" style="padding:24px 40px 16px">
<h1 style="margin:0 0 16px;font-size:26px;line-height:1.3;font-weight:600;color:#131740">${escapeHtml(title)}</h1>
${parts.map((part) => part.html).join("\n")}
</td></tr>
<tr><td class="pad" style="padding:0 40px 32px">
<div class="line soft" style="border-top:1px solid #E7E8EC;padding-top:20px;font-size:13px;line-height:1.6;color:#7D7F96">${footer.html}<br>MinaTokens, ${escapeHtml(site.network)} &middot; ${link(host, site.url)}</div>
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;
  const text = [
    title,
    ...parts.map((part) => part.text),
    `--\n${footer.text}\nMinaTokens, ${site.network}: ${site.url}`,
  ].join("\n\n");
  return { html, text };
}

const day = (date: Date) =>
  date.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });

export function apiKeyMail(params: {
  site: MailSite;
  name: string;
  address: string;
  jwt: string;
  validUntil: Date;
}): Mail {
  const { site, name, address, jwt, validUntil } = params;
  return {
    from: FROM_API,
    subject: `Your MinaTokens API key for ${site.network}`,
    ...page({
      site,
      title: "Your API key is ready",
      preheader: `It works on ${site.network} until ${day(validUntil)}.`,
      parts: [
        paragraph(`Hello ${escapeHtml(name)},`, `Hello ${name},`),
        paragraph(
          "With this key your code can launch, mint, buy and sell tokens through the MinaTokens API:",
          "With this key your code can launch, mint, buy and sell tokens through the MinaTokens API:"
        ),
        code(jwt),
        facts([
          ["Network", site.network],
          ["Address", address],
          ["Valid until", day(validUntil)],
        ]),
        heading("Try it"),
        code(
          `curl ${site.url}/api/v1/info/balance \\\n-H "x-api-key: YOUR_API_KEY" \\\n-H "content-type: application/json" \\\n-d '{"address":"${address}"}'`
        ),
        button("Read the documentation", DOCS),
        heading("Keep the key secret"),
        paragraph(
          `Anyone who has it can use the API in your name. Keep it on your server, never in the code of a web page or in a public repository. If somebody else has seen it, write to ${link(SUPPORT, `mailto:${SUPPORT}`)}, and we will block it.`,
          `Anyone who has it can use the API in your name. Keep it on your server, never in the code of a web page or in a public repository. If somebody else has seen it, write to ${SUPPORT}, and we will block it.`
        ),
      ],
      footer: {
        html: "You get this email because somebody asked for an API key with your email address. If it was not you, ignore it.",
        text: "You get this email because somebody asked for an API key with your email address. If it was not you, ignore it.",
      },
    }),
  };
}

export function keyExistsMail(params: {
  site: MailSite;
  address: string;
}): Mail {
  const { site, address } = params;
  return {
    from: FROM_API,
    subject: "Your MinaTokens API key could not be created",
    ...page({
      site,
      title: "This address already has an API key",
      preheader: "It was created with another email address.",
      parts: [
        paragraph(
          "We could not create an API key for this Mina address:",
          "We could not create an API key for this Mina address:"
        ),
        code(address),
        paragraph(
          "It already has a key, and that key was created with another email address. For safety we do not send it to a new one.",
          "It already has a key, and that key was created with another email address. For safety we do not send it to a new one."
        ),
        heading("What you can do"),
        paragraph(
          "Ask again with the email address that you used the first time. You will get a new key there. Or use another Mina address.",
          "Ask again with the email address that you used the first time. You will get a new key there. Or use another Mina address."
        ),
        helpLine(),
      ],
      footer: {
        html: "You get this email because somebody asked for an API key with your email address. If it was not you, ignore it.",
        text: "You get this email because somebody asked for an API key with your email address. If it was not you, ignore it.",
      },
    }),
  };
}

export function subscriptionMail(params: {
  site: MailSite;
  unsubscribeUrl: string;
}): Mail {
  const { site, unsubscribeUrl } = params;
  return {
    from: FROM_NEWS,
    subject: "Thank you for subscribing to MinaTokens news",
    ...page({
      site,
      title: "Thank you for subscribing",
      preheader: "We will write when there is something new.",
      parts: [
        paragraph(
          "You will hear from us when MinaTokens has something new: features of the launchpad, changes of the API, and news about tokens and NFTs on Mina.",
          "You will hear from us when MinaTokens has something new: features of the launchpad, changes of the API, and news about tokens and NFTs on Mina."
        ),
        paragraph(
          "Until then, have a look at the tokens that others have launched, or launch your own. You need only a Mina wallet.",
          "Until then, have a look at the tokens that others have launched, or launch your own. You need only a Mina wallet."
        ),
        button("Explore tokens", `${site.url}/explore`),
        paragraph(
          `For developers: ${link("documentation of the API", DOCS)}.`,
          `For developers: ${DOCS}`
        ),
      ],
      footer: {
        html: `You get this email because this address was entered on our site. ${link("Unsubscribe", unsubscribeUrl)}`,
        text: `You get this email because this address was entered on our site.\nUnsubscribe: ${unsubscribeUrl}`,
      },
    }),
    headers: {
      // Gmail and others show their own button for these two
      "List-Unsubscribe": `<${unsubscribeUrl}>`,
      "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    },
  };
}
