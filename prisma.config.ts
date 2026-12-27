import { defineConfig } from "prisma/config";
import { checkDatabaseUrl } from "./src/lib/db-guard";

// `prisma generate` needs no database. All other commands stop if the address
// is missing or belongs to the old database.
const url = process.env.POSTGRES_URL_NON_POOLING;

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  datasource: url ? { url: checkDatabaseUrl(url) } : undefined,
});
