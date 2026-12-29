/**
 * The link and the text for a social account in the metadata of a token.
 * People enter a name, a name with "@" or a whole address, so the known beginning is removed first.
 */
export function socialLink(
  social: { icon: string; href: string; symbol: string },
  value: string
): { href: string; text: string } | undefined {
  const entered = value.trim();
  if (social.icon === "website") {
    const href = /^https?:\/\//i.test(entered) ? entered : `https://${entered}`;
    return URL.canParse(href) ? { href, text: entered } : undefined;
  }
  const { host } = new URL(social.href);
  const name = entered
    .replace(/^https?:\/\//i, "")
    .replace(/^(www|m|mobile)\./i, "")
    .replace(
      new RegExp(
        `^(${host.replace(/^www\./, "").replaceAll(".", "\\.")}${
          { twitter: "|twitter\\.com", discord: "|discord\\.com/invite" }[
            social.icon
          ] ?? ""
        })/`,
        "i"
      ),
      ""
    )
    .replace(/^@+/, "")
    .replace(/\/+$/, "");
  if (name === "") return undefined;
  return {
    href: social.href + (social.icon === "tiktok" ? "@" : "") + encodeURI(name),
    text: social.symbol + name,
  };
}
