import { createHash } from "node:crypto";
import type { Client } from "pg";

/**
 * Developers, their API keys, and the lists of blocked and allowed addresses.
 * A table comes after the tables it refers to.
 */
export const TABLES = [
  "APIKey",
  "APIKeyChain",
  "APIKeyHistory",
  "RevokedKeys",
  "AddressBlacklist",
  "EmailBlacklist",
  "DiscordBlacklist",
  "AddressWhitelist",
  "KYC",
  "EmailSubscriptions",
] as const;

export interface CopiedTable {
  table: string;
  /** rows in the old database */
  from: number;
  /** rows in the new database */
  to: number;
  same: boolean;
}

type Row = (string | null)[];

const quote = (name: string) => `"${name.replaceAll('"', '""')}"`;

async function columns(db: Client, table: string): Promise<string[]> {
  const { rows } = await db.query<{ name: string }>(
    `SELECT column_name AS name FROM information_schema.columns
     WHERE table_schema = current_schema() AND table_name = $1
     ORDER BY column_name`,
    [table]
  );
  return rows.map(({ name }) => name);
}

/** All rows as text, so that no value changes on the way, for example a time by the time zone. */
async function read(db: Client, table: string, names: string[]): Promise<Row[]> {
  const list = names.map((name) => `${quote(name)}::text`).join(", ");
  const { rows } = await db.query<Row>({
    text: `SELECT ${list} FROM ${quote(table)}`,
    rowMode: "array",
  });
  return rows;
}

function fingerprint(rows: Row[]): string {
  const lines = rows.map((row) => JSON.stringify(row)).sort();
  return createHash("sha256").update(lines.join("\n")).digest("hex");
}

/**
 * Copies the tables. The old database is only read, in a read-only transaction.
 * The new one gets everything or nothing, and only if its tables are empty.
 * Without `write` nothing is written, the result shows the current state.
 */
export async function copyTables(
  from: Client,
  to: Client,
  write: boolean
): Promise<CopiedTable[]> {
  await from.query("BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY");
  await to.query(write ? "BEGIN" : "BEGIN TRANSACTION READ ONLY");
  try {
    const result: CopiedTable[] = [];
    for (const table of TABLES) {
      const names = await columns(to, table);
      if (names.length === 0)
        throw new Error(`The new database has no table ${table}, run db:deploy`);
      if (names.join() !== (await columns(from, table)).join())
        throw new Error(`The columns of ${table} are different`);

      const rows = await read(from, table, names);
      if (write) {
        if ((await read(to, table, names)).length > 0)
          throw new Error(`${table} in the new database is not empty`);
        const values = names.map((_, index) => `$${index + 1}`).join(", ");
        const text = `INSERT INTO ${quote(table)} (${names.map(quote).join(", ")}) VALUES (${values})`;
        for (const row of rows) await to.query(text, row);
      }
      const copied = await read(to, table, names);
      const same = fingerprint(copied) === fingerprint(rows);
      if (write && !same) throw new Error(`${table} is different after the copy`);
      result.push({ table, from: rows.length, to: copied.length, same });
    }
    await to.query("COMMIT");
    return result;
  } catch (error) {
    await to.query("ROLLBACK");
    throw error;
  } finally {
    await from.query("ROLLBACK");
  }
}
