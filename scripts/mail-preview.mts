/**
 * Writes all e-mails of the site with sample data as pages for the browser.
 * Nothing is sent:
 *
 *   npm run mail:preview
 */
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { classicMigrationRequestMail } from "../src/lib/mail/classic-migration";
import {
  apiKeyMail,
  keyExistsMail,
  type MailSite,
  subscriptionMail,
} from "../src/lib/mail/templates";

const site: MailSite = {
  url: "https://devnet.minatokens.com",
  network: "Mina Devnet",
};
const address = "B62qjYPVrLrDoYaDtPnpCJzLE4v3Wzb76Mz9YbTD4Xtc3Zm9gxoWf9t";

const mails = {
  "api-key": apiKeyMail({
    site,
    name: "Alex Example",
    address,
    jwt: `sample.${"This1Is2Not3A4Real5Key6".repeat(12)}.sample`,
    validUntil: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000),
  }),
  "key-exists": keyExistsMail({ site, address }),
  subscription: subscriptionMail({
    site,
    unsubscribeUrl: `${site.url}/api/unsubscribe?email=alex%40example.com&key=sample`,
  }),
  "classic-migration-one": classicMigrationRequestMail({
    site,
    creatorAddress: address,
    collections: ["Sample Collection Alpha"],
    email: "creator@example.com",
    discord: "creator_handle",
  }),
  "classic-migration-two": classicMigrationRequestMail({
    site,
    creatorAddress: address,
    collections: ["Sample Collection Beta", "Sample Collection Gamma"],
    telegram: "@creator_tg",
  }),
};

const folder = process.argv[2] ?? mkdtempSync(path.join(tmpdir(), "mails-"));
for (const [name, mail] of Object.entries(mails)) {
  writeFileSync(path.join(folder, `${name}.html`), mail.html);
  writeFileSync(path.join(folder, `${name}.txt`), mail.text);
  console.log(`${mail.subject}\n  ${path.join(folder, `${name}.html`)}`);
}
