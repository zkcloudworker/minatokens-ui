/** The first four groups of an IPv6 address: one customer usually gets all addresses that start with them. */
function ipv6Network(ip: string): string {
  const [head = "", tail] = ip.toLowerCase().split("%")[0].split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const zeros =
    tail === undefined ? 0 : Math.max(0, 8 - left.length - right.length);
  return [...left, ...Array(zeros).fill("0"), ...right]
    .slice(0, 4)
    .map((group) => group.replace(/^0+(?=.)/, ""))
    .join(":");
}

/**
 * The key for the limits of one caller. Vercel sets both headers itself and
 * replaces the values that a caller sends.
 */
export function clientIpKey(
  header: (name: string) => string | null | undefined
): string {
  const ip = (
    header("x-real-ip") ||
    header("x-forwarded-for")?.split(",")[0] ||
    ""
  ).trim();
  const ipv4 = ip.match(/^(?:::ffff:)?(\d{1,3}(?:\.\d{1,3}){3})$/i);
  if (ipv4) return ipv4[1];
  return ip.includes(":") ? `${ipv6Network(ip)}::/64` : "unknown";
}
