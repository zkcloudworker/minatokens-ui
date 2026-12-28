/**
 * Creates the search indices with a suffix, with the settings of the indices
 * without one, but without their records. It is needed once for every chain:
 *
 *   npm run search:create -- --chain devnet             only shows what is missing
 *   npm run search:create -- --chain devnet --write     creates the indices
 *
 * The site would create a missing index too, but without the settings, and then
 * the lists stay empty, because they filter by fields that need a setting.
 */
import { readFileSync } from "node:fs";
import { parseArgs, parseEnv } from "node:util";
import { searchClient } from "@algolia/client-search";

const { values } = parseArgs({
  options: {
    chain: { type: "string" },
    env: { type: "string", default: ".env.devnet.local" },
    write: { type: "boolean", default: false },
  },
});
if (values.chain !== "devnet" && values.chain !== "mainnet")
  throw new Error("Add --chain devnet or --chain mainnet");
process.env.NEXT_PUBLIC_CHAIN = `mina:${values.chain}`;
const { searchIndexName } = await import("../src/lib/algolia-index");

const env = parseEnv(readFileSync(values.env, "utf8"));
const indices = [
  {
    index: "tokens",
    project: env.ALGOLIA_PROJECT,
    key: env.ALGOLIA_KEY,
    suffix: env.ALGOLIA_INDEX_SUFFIX,
  },
  {
    index: "standard",
    project: env.NFT_ALGOLIA_PROJECT,
    key: env.NFT_ALGOLIA_KEY,
    suffix: env.NFT_ALGOLIA_INDEX_SUFFIX,
  },
] as const;

for (const { index, project, key, suffix } of indices) {
  if (!project || !key || !suffix) {
    console.log(`${index}: skipped, ${values.env} has no project, key or suffix`);
    continue;
  }
  const source = searchIndexName(index, undefined);
  const destination = searchIndexName(index, suffix);
  const client = searchClient(project, key);
  if (await client.indexExists({ indexName: destination })) {
    console.log(`${destination}: exists, nothing to do`);
    continue;
  }
  if (!values.write) {
    console.log(`${destination}: missing, --write creates it from ${source}`);
    continue;
  }
  const { taskID } = await client.operationIndex({
    indexName: source,
    operationIndexParams: {
      operation: "copy",
      destination,
      scope: ["settings", "synonyms", "rules"],
    },
  });
  await client.waitForTask({ indexName: source, taskID });
  const settings = await client.getSettings({ indexName: destination });
  console.log(
    `${destination}: created, filters by ${settings.attributesForFaceting?.join(", ") ?? "nothing"}`
  );
}
