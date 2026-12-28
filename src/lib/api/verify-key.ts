import "server-only";
import { jwtVerify } from "jose";
import { prisma } from "@/lib/db";
import { isAddress } from "@/lib/validate";

export interface ApiKeyOwner {
  address: string;
  name: string;
  email: string;
}

/** The owner of the API key by its signature, or undefined. */
export async function apiKeyOwner(
  apiKey: unknown
): Promise<ApiKeyOwner | undefined> {
  const secret = process.env.API_SECRET;
  if (!secret) throw new Error("API_SECRET is not set");
  if (typeof apiKey !== "string" || apiKey.length > 5000) return undefined;
  try {
    const { payload } = await jwtVerify(
      apiKey,
      new TextEncoder().encode(secret),
      { algorithms: ["HS256"] }
    );
    const { address, name, email } = payload;
    return isAddress(address) &&
      typeof name === "string" &&
      name !== "" &&
      typeof email === "string" &&
      email !== ""
      ? { address, name, email }
      : undefined;
  } catch {
    return undefined;
  }
}

export async function isRevoked(address: string): Promise<boolean> {
  const revoked = await prisma.revokedKeys.findUnique({ where: { address } });
  return revoked !== null;
}

/** The owner of the API key if the key is valid and not revoked, or undefined. */
export async function verifyApiKey(
  apiKey: unknown
): Promise<ApiKeyOwner | undefined> {
  const owner = await apiKeyOwner(apiKey);
  return owner && !(await isRevoked(owner.address)) ? owner : undefined;
}
