import test from "node:test";
import assert from "node:assert/strict";
import { classify } from "../src/classify.mjs";
import { explain, separated } from "../src/evidence.mjs";
import { RULES, scorecard } from "../src/rules.mjs";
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
test("differences are explained, with changed numbers paired", () => {
  assert.deepEqual(explain({ gone: ["text: Price $99", "text: Hi"], added: ["text: Price $149", "link: /x"] }), ['A number differs. Reference "text: Price $99", here "text: Price $149".', "Missing here: text: Hi", "Only here: link: /x"]);
});
test("the scorecard counts catches and wrong flags", () => {
  const ua = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";
  const make = (page = {}, server = {}) => ({ page: { userAgent: ua, platform: "Linux x86_64", language: "en-US", languages: "en-US", engine: "blink", changedFunctions: "", ...page }, worker: { userAgent: ua }, server: { userAgent: ua, acceptLanguage: "en-US,en;q=0.9", ...server } });
  const s = scorecard([{ name: "me", label: "person", signals: make() }, { name: "slow pc", label: "person", signals: make({ webglRenderer: "SwiftShader" }) }, { name: "bot", label: "automation", signals: make({ automationFlag: true }) }, { name: "fake", label: "altered", signals: make({ engine: "gecko" }) }], RULES);
  assert.deepEqual(s.overall, { automation: "1 of 1", altered: "1 of 1", person: "0 of 2" });
  assert.equal(s.rules.find(r => r.name === "softwareGraphics").person, "1 of 2");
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

test("AI rules: both formats, disk cache, and only rules that pass are kept", async () => {
  const http = await import("node:http"), { suggest } = await import("../src/suggest.mjs"), { mkdtemp } = await import("node:fs/promises"), { tmpdir } = await import("node:os");
  const reply = JSON.stringify({ rules: [
    { name: "touchDesktop", kind: "contradiction", about: "ok", when: [{ signal: "page.touchPoints", is: "above", value: 3 }] },
    { name: "everyone", kind: "hint", about: "too wide", when: [{ signal: "page.platform", is: "contains", value: "Linux" }] },
    { name: "code", kind: "hint", about: "bad", when: [{ signal: "page.platform", is: "constructor", value: "x" }] }] });
  const calls = [], s = http.createServer((q, r) => { let b = ""; q.on("data", d => { b += d; }); q.on("end", () => { calls.push([q.url, JSON.parse(b), q.headers]);
    r.end(JSON.stringify(q.url.endsWith("/messages") ? { content: [{ type: "text", text: reply }], usage: { input_tokens: 5, cache_read_input_tokens: 95, output_tokens: 9 } } : { choices: [{ message: { content: "```json\n" + reply + "\n```" } }], usage: { prompt_tokens: 100, prompt_cache_hit_tokens: 64, completion_tokens: 9 } })); }); });
  await new Promise(r => s.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${s.address().port}`, dir = await mkdtemp(tmpdir() + "/ofp-"), who = (label, touchPoints) => ({ label, signals: { page: { platform: "Linux", touchPoints }, server: {} } });
  const records = [who("altered", 9), who("person", 0), who("person", 0), who("person", 1), who("person", 2)];
  const first = await suggest(records, {}, { baseUrl: base, model: "m", apiKey: "k" }, dir), again = await suggest(records, {}, { baseUrl: base, model: "m", apiKey: "k" }, dir);
  assert.deepEqual(first.tested.map(t => t.kept), [true, false, false]); assert.deepEqual(first.usage, { input: 100, output: 9, cached: 64 }); assert.equal(first.heldBack, 2);
  assert.equal(again.fromDisk, true); assert.equal(calls.length, 1);
  assert.ok(!calls[0][1].messages[1].content.includes("Linux"), "signals that do not differ are not sent");
  const other = await suggest(records, {}, { format: "anthropic", baseUrl: base, model: "m", apiKey: "k" }, dir);
  assert.deepEqual(other.usage, { input: 100, output: 9, cached: 95 }); assert.equal(calls[1][2]["x-api-key"], "k");
  assert.equal((await suggest(records.slice(1), {}, { baseUrl: base }, dir)).missed, 0); assert.equal(calls.length, 2);
  s.close(); s.closeAllConnections();
});
