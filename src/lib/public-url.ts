/** An https address with a normal host name: no IP addresses, ports, passwords or local names. */
export function isPublicHttpsUrl(address: string): boolean {
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    return false;
  }
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  return (
    url.protocol === "https:" &&
    url.port === "" &&
    url.username === "" &&
    url.password === "" &&
    /\.[a-z][a-z0-9-]*[a-z0-9]$/.test(host) &&
    !/\.(local|localhost|internal|lan|home|corp|test|invalid|arpa)$/.test(host)
  );
}
