import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { describe, it } from "node:test";
import { checkDatabaseUrl } from "../src/lib/db-guard";

const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");
const blocked = [sha256("ep-old-name-123.eu-central-1.aws.neon.tech")];

describe("checkDatabaseUrl", () => {
  it("returns the address of another database unchanged", () => {
    const url = "postgresql://user:secret@ep-new-name-456-pooler.eu-central-1.aws.neon.tech/db";
    assert.equal(checkDatabaseUrl(url, blocked), url);
    assert.equal(checkDatabaseUrl(url), url);
  });

  for (const host of [
    "ep-old-name-123.eu-central-1.aws.neon.tech",
    "ep-old-name-123-pooler.eu-central-1.aws.neon.tech",
    "EP-OLD-NAME-123-pooler.eu-central-1.aws.neon.tech",
  ])
    it(`refuses the old database at ${host}`, () => {
      assert.throws(
        () => checkDatabaseUrl(`postgresql://user:secret@${host}/db`, blocked),
        (error: Error) => /old database/.test(error.message) && !/secret|neon/.test(error.message)
      );
    });

  it("refuses a missing or broken address without showing it", () => {
    assert.throws(() => checkDatabaseUrl(undefined), /not set/);
    assert.throws(() => checkDatabaseUrl(""), /not set/);
    assert.throws(
      () => checkDatabaseUrl("user:secret@somewhere"),
      (error: Error) => !/secret/.test(error.message)
    );
  });
});
