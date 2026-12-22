import test from "node:test";
import assert from "node:assert/strict";
import { classify, compareFacts } from "../src/classify.mjs";
import { separated } from "../src/influence.mjs";
import { disallowed } from "../src/site.mjs";
import { proxyVerdict } from "../src/proxy.mjs";
const v = o => ({ status: 200, title: "", text: "Hello world", headers: {}, hosts: [], frames: [], facts: new Set(), ...o });
test("response labels", () => {
  assert.equal(classify(v({})).outcome, "ok");
  assert.equal(classify(v({ status: 403 })).outcome, "blocked");
  assert.equal(classify(v({ status: 429 })).outcome, "rate_limited");
  assert.equal(classify(v({ status: 500 })).outcome, "error");
  assert.equal(classify(v({ text: " " })).outcome, "empty");
  assert.equal(classify(v({ status: 403, headers: { "cf-mitigated": "challenge" } })).outcome, "challenge");
  assert.equal(classify(v({ frames: ["https://newassets.hcaptcha.com/x"] })).outcome, "ok");
  assert.equal(classify(v({ status: 403, frames: ["https://geo.captcha-delivery.com/x"] })).captcha, "DataDome");
  assert.equal(classify(v({ text: "How to verify you are human. " + "An article. ".repeat(80) })).outcome, "ok");
  assert.equal(classify(v({}), { expect: { contains: ["Price"] } }).outcome, "altered");
});
test("changed numbers are paired with the reference", () => {
  const d = compareFacts(["text: Price $99", "text: Hi"], new Set(["text: Price $149", "text: Hi"]));
  assert.deepEqual(d.numbers, [{ reference: "text: Price $99", got: "text: Price $149" }]);
});
test("a fact counts only when it fully separates the groups", () => {
  const s = (...a) => new Set(a);
  assert.deepEqual(separated([s("a", "x"), s("a", "y")], [s("b", "x"), s("b")]), { gone: ["a"], added: ["b"] });
});
test("robots.txt", () => {
  const r = "User-agent: bot\nDisallow: /\n\nUser-agent: *\nDisallow: /private\nAllow: /private/ok\n";
  assert.equal(disallowed(r, "/"), false); assert.equal(disallowed(r, "/private/x"), true); assert.equal(disallowed(r, "/private/ok"), false);
  assert.equal(disallowed("User-agent: *\nDisallow:\n", "/"), false);
});
test("proxy problems", () => {
  assert.equal(proxyVerdict({ directIp: "8.8.8.8", exitIp: "9.9.9.9", webrtc: ["9.9.9.9"] }).problems.length, 0);
  assert.match(proxyVerdict({ directIp: "8.8.8.8", exitIp: "9.9.9.9", webrtc: ["8.8.8.8"] }).problems[0], /real public address/);
  assert.match(proxyVerdict({ directIp: "8.8.8.8", exitIp: "8.8.8.8", webrtc: [] }).problems[0], /same address/);
});
test("--set changes any config value", async () => {
  const { override } = await import("../src/config.mjs"), raw = { browsers: { a: { headless: true } } };
  override(raw, "browsers.a.headless=false"); override(raw, "browsers.b.context.locale=de-DE");
  assert.deepEqual(raw, { browsers: { a: { headless: false }, b: { context: { locale: "de-DE" } } } });
  assert.throws(() => override(raw, "__proto__.x=1"));
});
test("a resumed TLS connection has the same fingerprint as a fresh one", async () => {
  const { ja4 } = await import("../src/tls.mjs"), u16 = n => [n >> 8, n & 255];
  const hello = types => { const e = types.flatMap(t => [...u16(t), 0, 0]); return Buffer.from([3, 3, ...Array(32).fill(0), 0, 0, 2, 0x13, 0x01, 1, 0, ...u16(e.length), ...e]); };
  assert.equal(ja4(hello([0, 23, 41])), ja4(hello([0, 23])));
  assert.notEqual(ja4(hello([0, 23, 35])), ja4(hello([0, 23])));
});
