import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { checkDatabaseUrl } from "./db-guard";
import { hasPrivateKey } from "./private-keys";

const globalForPrisma = globalThis as unknown as { prisma: PrismaClient };

function createPrismaClient() {
  const adapter = new PrismaPg({
    connectionString: checkDatabaseUrl(process.env.POSTGRES_PRISMA_URL),
  });
  // Private keys are never saved, also not encrypted. This refuses every query
  // with a key in it, whatever a request contains.
  return new PrismaClient({ adapter }).$extends({
    query: {
      $allModels: {
        $allOperations({ args, query }) {
          if (hasPrivateKey(args))
            throw new Error("A private key must not get into the database");
          return query(args);
        },
      },
    },
  }) as unknown as PrismaClient;
}

export const prisma =
  globalForPrisma.prisma ?? createPrismaClient();

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma;
