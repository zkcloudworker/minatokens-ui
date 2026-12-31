import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { onAuroProvider } from "../src/lib/auro-provider";

const EVENT = "mina:announceProvider";
type FakeWindow = EventTarget & { mina?: { isAuro: boolean } };
const globals = globalThis as { window?: unknown };
const auro = { isAuro: true };
let page: FakeWindow;

describe("onAuroProvider", () => {
  beforeEach(() => {
    page = new EventTarget() as FakeWindow;
    globals.window = page;
  });
  afterEach(() => {
    delete globals.window;
  });

  it("calls back at once when Auro is already in the page", () => {
    page.mina = auro;
    const found: unknown[] = [];
    onAuroProvider((mina) => found.push(mina));
    page.dispatchEvent(new Event(EVENT));
    assert.deepEqual(found, [auro]);
  });

  it("calls back once when Auro comes after the page has started", () => {
    const found: unknown[] = [];
    onAuroProvider((mina) => found.push(mina));
    assert.equal(found.length, 0);
    page.mina = auro;
    page.dispatchEvent(new Event(EVENT));
    page.dispatchEvent(new Event(EVENT));
    assert.deepEqual(found, [auro]);
  });

  it("keeps waiting when another wallet announces itself first", () => {
    const found: unknown[] = [];
    onAuroProvider((mina) => found.push(mina));
    page.dispatchEvent(new Event(EVENT));
    assert.equal(found.length, 0);
    page.mina = auro;
    page.dispatchEvent(new Event(EVENT));
    assert.deepEqual(found, [auro]);
  });

  it("does not call back after the page part is gone", () => {
    const found: unknown[] = [];
    const stop = onAuroProvider((mina) => found.push(mina));
    stop();
    page.mina = auro;
    page.dispatchEvent(new Event(EVENT));
    assert.equal(found.length, 0);
  });
});
