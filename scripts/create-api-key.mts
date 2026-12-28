/**
 * Creates a key for the REST API and writes only the key to stdout:
 *
 *   npm run --silent api-key -- <address> <name> <email> [expiry] | pbcopy
 *
 * The address must also have a row in the APIKey table, because the API
 * records every call for that row.
 */
import { SignJWT } from "jose";

const [address, name, email, expiry = "1y"] = process.argv.slice(2);
const secret = process.env.API_SECRET;
if (!secret) throw new Error("API_SECRET is not set");
if (!address || !name || !email)
  throw new Error("Usage: api-key <address> <name> <email> [expiry]");

const key = await new SignJWT({ address, name, email })
  .setProtectedHeader({ alg: "HS256", typ: "JWT" })
  .setIssuedAt()
  .setIssuer("minatokens.com")
  .setExpirationTime(expiry)
  .sign(new TextEncoder().encode(secret));
process.stdout.write(key);
