import { createHash } from "node:crypto";

/**
 * SHA-256 of the host names of databases that this version must never use.
 * The first one is the database from before the Mesa upgrade: it is kept
 * unchanged, and new deployments have a database of their own.
 */
const BLOCKED_HOSTS: readonly string[] = [
  "45d64f0d85e961993698598ab667e6aae1cf01d6815481298e05287fddf7185f",
];

/** The pooled and the direct address of a Neon database differ only in "-pooler". */
function hostHash(host: string): string {
  const [first = "", ...rest] = host.toLowerCase().split(".");
  return createHash("sha256")
    .update([first.replace(/-pooler$/, ""), ...rest].join("."))
    .digest("hex");
}

/** True if the address belongs to the database from before the Mesa upgrade. */
export function isOldDatabase(url: string): boolean {
  return (
    URL.canParse(url) && BLOCKED_HOSTS.includes(hostHash(new URL(url).hostname))
  );
}

/**
 * Returns the database address if it may be used, and throws otherwise.
 * The error never contains the address, because it includes the password.
 */
export function checkDatabaseUrl(
  url: string | undefined,
  blockedHosts: readonly string[] = BLOCKED_HOSTS
): string {
  if (!url) throw new Error("The database address is not set");
  let host: string;
  try {
    host = new URL(url).hostname;
  } catch {
    throw new Error("The database address is not a valid URL");
  }
  if (!host) throw new Error("The database address has no host name");
  if (blockedHosts.includes(hostHash(host)))
    throw new Error(
      "This is the old database from before the Mesa upgrade. It must not be used by this version."
    );
  return url;
}
