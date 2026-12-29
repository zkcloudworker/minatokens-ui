import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { socials_item } from "../data/socials";
import { socialLink } from "../src/lib/social-link";

const link = (icon: string, value: string) => {
  const social = socials_item.find((s) => s.icon === icon);
  assert.ok(social, icon);
  return socialLink(social, value);
};

describe("the social accounts of a token", () => {
  it("accepts a name, a name with @ and a whole address", () => {
    for (const value of [
      "MinaAurum",
      "@MinaAurum",
      "https://x.com/MinaAurum",
      "https://www.twitter.com/MinaAurum/",
    ])
      assert.deepEqual(link("twitter", value), {
        href: "https://x.com/MinaAurum",
        text: "@MinaAurum",
      });
    for (const value of [
      "mina-aurum",
      "discord.gg/mina-aurum",
      "https://discord.com/invite/mina-aurum",
    ])
      assert.deepEqual(link("discord", value), {
        href: "https://discord.gg/mina-aurum",
        text: "https://discord.gg/mina-aurum",
      });
    assert.equal(link("telegram", "@MinaAurumOfficial")?.href, "https://t.me/MinaAurumOfficial");
    assert.equal(link("instagram", "@mina_aurum")?.text, "@mina_aurum");
    assert.equal(link("tiktok", "@mina")?.href, "https://www.tiktok.com/@mina");
  });
  it("never leaves the site of the social account", () => {
    for (const { icon, href } of socials_item.filter((s) => s.icon !== "website"))
      for (const value of ["//evil.example", "@evil.example", "https://evil.example/x", "javascript:alert(1)", "../../x"]) {
        const result = link(icon, value);
        if (result) assert.equal(new URL(result.href).host, new URL(href).host);
      }
  });
  it("opens only web addresses as a web site", () => {
    assert.equal(link("website", "aurum.example")?.href, "https://aurum.example");
    assert.equal(link("website", "http://aurum.example/a")?.href, "http://aurum.example/a");
    for (const value of ["javascript:alert(1)", "data:text/html,x", " "]) {
      const result = link("website", value);
      if (result) assert.match(new URL(result.href).protocol, /^https?:$/);
    }
  });
  it("shows nothing for an empty name", () => {
    assert.equal(link("twitter", "@"), undefined);
    assert.equal(link("discord", "https://discord.gg/"), undefined);
  });
});
