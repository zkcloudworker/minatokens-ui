import { escapeHtml } from "../html";
import { type Mail, type MailSite } from "./templates";

const FROM_NEWS = "MinaTokens <news@minatokens.com>";
const FONT =
  "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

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
    .line { border-color: #363A5D !important; }
    a { color: #B9A0FF !important; }
  }`;

export interface ClassicMigrationMailParams {
  site: MailSite;
  creatorAddress: string;
  collections: readonly string[];
  email?: string;
  discord?: string;
  telegram?: string;
}

/**
 * Formats the support notification e-mail sent to `support@minanft.io` when a
 * verified classic collection creator asks to discuss migration.
 */
export function classicMigrationRequestMail(
  params: ClassicMigrationMailParams
): Mail {
  const { site, creatorAddress, collections, email, discord, telegram } =
    params;
  const isMultiple = collections.length > 1;
  const collectionLabel = isMultiple ? "Collections" : "Collection";
  const collectionList = collections.join(", ");
  const subject = `Classic MinaNFT migration request (${site.network}): ${collectionList}`;
  const title = isMultiple
    ? `Classic migration request (${collections.length} collections)`
    : `Classic migration request: ${collections[0] ?? ""}`;
  const intro = isMultiple
    ? `A verified classic collection creator signed a migration inquiry for ${collections.length} collections from the ${site.network} site.`
    : `A verified classic collection creator signed a migration inquiry for their collection from the ${site.network} site.`;

  const rows: [string, string][] = [
    ["Site network", site.network],
    ["Creator wallet", creatorAddress],
    [collectionLabel, collectionList],
  ];
  if (email) rows.push(["E-mail", email]);
  if (discord) rows.push(["Discord", discord]);
  if (telegram) rows.push(["Telegram", telegram]);

  const rowsHtml = rows
    .map(
      ([name, value]) =>
        `<tr><td class="soft line" valign="top" style="padding:10px 16px 10px 0;border-bottom:1px solid #E7E8EC;font-size:13px;line-height:1.5;color:#7D7F96;white-space:nowrap">${escapeHtml(name)}</td><td class="strong line" style="padding:10px 0;border-bottom:1px solid #E7E8EC;font-size:13px;line-height:1.5;color:#131740;word-break:break-all">${escapeHtml(value)}</td></tr>`
    )
    .join("");
  const rowsText = rows.map(([name, value]) => `${name}: ${value}`).join("\n");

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
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${escapeHtml(intro)}</div>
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
<p class="body" style="margin:0 0 16px;font-size:16px;line-height:1.6;color:#5A5D79">${escapeHtml(intro)}</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 16px">${rowsHtml}</table>
<p class="body" style="margin:0 0 16px;font-size:16px;line-height:1.6;color:#5A5D79">Contact the creator directly to discuss migration details. Nothing is migrated automatically.</p>
</td></tr>
<tr><td class="pad" style="padding:0 40px 32px">
<div class="line soft" style="border-top:1px solid #E7E8EC;padding-top:20px;font-size:13px;line-height:1.6;color:#7D7F96">Sent after a verified wallet signature on MinaNFT.<br>MinaTokens, ${escapeHtml(site.network)} &middot; <a href="${url}">${escapeHtml(host)}</a></div>
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;

  const text = [
    title,
    intro,
    rowsText,
    "Contact the creator directly to discuss migration details. Nothing is migrated automatically.",
    `--\nSent after a verified wallet signature on MinaNFT.\nMinaTokens, ${site.network}: ${site.url}`,
  ].join("\n\n");

  return {
    from: FROM_NEWS,
    subject,
    html,
    text,
    ...(email ? { headers: { "Reply-To": email } } : {}),
  };
}
