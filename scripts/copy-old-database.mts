/**
 * Copies the developers with their API keys, and the lists of blocked and
 * allowed addresses, from the old database to the new one. It is needed once:
 *
 *   npm run db:copy                 shows the number of rows, writes nothing
 *   npm run db:copy -- --write      copies
 *
 * The old address is read from .env.local, the new one from .env.devnet.local.
 * The old database is only read. No row is printed or saved to a file.
 */
import { readFileSync } from "node:fs";
import { parseArgs, parseEnv } from "node:util";
import { Client } from "pg";
import { checkDatabaseUrl, isOldDatabase } from "../src/lib/db-guard";
import { copyTables } from "./copy-tables.mts";

const { values } = parseArgs({
  options: {
    from: { type: "string", default: ".env.local" },
    to: { type: "string", default: ".env.devnet.local" },
    write: { type: "boolean", default: false },
  },
});

function databaseUrl(file: string): string {
  const url = parseEnv(readFileSync(file, "utf8")).POSTGRES_URL_NON_POOLING;
  if (!url) throw new Error(`${file} has no POSTGRES_URL_NON_POOLING`);
  return url;
}

const oldUrl = databaseUrl(values.from);
if (!isOldDatabase(oldUrl))
  throw new Error(`${values.from} does not have the address of the old database`);
const newUrl = checkDatabaseUrl(databaseUrl(values.to));

const from = new Client({ connectionString: oldUrl });
const to = new Client({ connectionString: newUrl });
try {
  await Promise.all([from.connect(), to.connect()]);
  console.table(await copyTables(from, to, values.write));
  console.log(
    values.write
      ? "Copied."
      : "Nothing was written. To copy: npm run db:copy -- --write"
  );
} finally {
  await Promise.allSettled([from.end(), to.end()]);
}
