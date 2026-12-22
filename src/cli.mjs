#!/usr/bin/env node
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { parseArgs } from "node:util";
import { loadConfig, redact } from "./config.mjs";
import { startServer } from "./server.mjs";
import { analyse, collect } from "./leaks.mjs";
import { influence } from "./influence.mjs";
import { testSite } from "./site.mjs";
import { buildNote } from "./browser.mjs";
import { compare } from "./compare.mjs";
import { checkProxy } from "./proxy.mjs";
import { html } from "./report.mjs";
import { runScenario } from "./scenario.mjs";
import { selftest } from "./selftest.mjs";

const HELP = `openfingerprint <command> [options]

  leaks      What does each browser reveal, and can a tracker follow it?
  capture    Save the fingerprint of a real person's browser. Open the printed address in it.
  compare    How does a tested browser differ from that capture?
  site       What does a website answer: normal page, human check, block, or a different page?
  influence  Which single signal changes what a website shows?
  run        Follow written steps in one open browser, changing settings on the way.
  proxy      Does the proxy hide the real address, including through WebRTC?
  selftest   Check the detectors against planted leaks and demo pages.

  --browser chromium,firefox,webkit   names from the config file (default: chromium)
  --driver playwright|cdp|bidi        how to control the browser (default: from the config file)
  --set browsers.chrome.headless=false   change any config value for this run; repeatable
  --scenario moving-user              a scenario from the config file
  --proxy direct,example              names from the config file (default: direct)
  --site demo-shop                    a site from the config file
  --url https://your-site.example     a page that is not in the config file
  --only language,timezone            influence: limit the signals
  --reference references/me.json      capture and compare: the reference file
  --runs 5  --delay 5  --headed  --screenshots  --out report  --config openfingerprint.config.json`;
const main = async () => {
  const list = { type: "string" };
  const { values: o, positionals: [command] } = parseArgs({ allowPositionals: true, options: {
    browser: { ...list, default: "chromium" }, proxy: { ...list, default: "direct" }, driver: list, scenario: list, set: { ...list, multiple: true }, site: list, url: list, only: list, reference: { ...list, default: "references/me.json" },
    runs: { ...list, default: "5" }, delay: { ...list, default: "5" }, out: { ...list, default: "report" }, config: { ...list, default: "openfingerprint.config.json" },
    headed: { type: "boolean" }, screenshots: { type: "boolean" }, help: { type: "boolean" } } });
  if (o.help || !["leaks", "capture", "compare", "site", "influence", "run", "proxy", "selftest"].includes(command)) { console.log(HELP); return o.help ? 0 : 1; }
  const runs = Number(o.runs), delay = Number(o.delay), names = o.browser.split(","), proxies = o.proxy.split(",");
  if (!Number.isInteger(runs) || runs < 2 || runs > 50) throw new Error("--runs must be a whole number from 2 to 50.");
  if (!(delay >= 0)) throw new Error("--delay must be a number of seconds.");
  const config = await loadConfig(o.config, o.set), log = m => console.error(m);
  const spec = n => ({ ...config.browser(n), ...(o.driver ? { driver: o.driver } : {}), ...(o.headed ? { headless: false } : {}) });
  const specs = Object.fromEntries(names.map(n => [n, spec(n)]));
  const attempt = async f => { try { return await f(); } catch (e) { return { error: redact(e.message.split("\n")[0]) }; } };
  const result = { date: new Date().toISOString() };

  if (command === "selftest") { let ok = true; for (const n of names) { console.log(`\n${n}`); ok = await selftest(specs[n]) && ok; } return ok ? 0 : 1; }
  if (command === "capture") {
    let saved; const done = new Promise(r => { saved = r; });
    const server = await startServer({ onCapture: saved });
    console.log(`Open this address in the browser you use every day, then press Save:\n  ${server.https("site-a")}/capture\nThe browser will warn about the certificate, because the page is served from this computer.`);
    const data = await done; await mkdir(dirname(o.reference), { recursive: true });
    await writeFile(o.reference, JSON.stringify(data, null, 2), { mode: 0o600 });
    console.log(`Saved to ${o.reference}. It identifies that browser, so keep it private.`);
    await new Promise(r => setTimeout(r, 500)); server.close(); return 0;
  }

  const server = await startServer();
  try {
    if (command === "leaks") {
      result.leaks = {};
      for (const n of names) {
        const r = result.leaks[n] = await attempt(async () => ({ ...analyse(await collect(specs[n], server, runs, m => log(`${n}: ${m}`))), note: buildNote(specs[n]) }));
        console.log(r.error ? `\n${n}: not tested. ${r.error}` : `\n${n} ${r.version}`);
        if (r.note) console.log(`  ${r.note}`);
        for (const f of r.findings ?? []) console.log(`  ${f.severity.padEnd(6)} ${f.check}/${f.signal}: ${f.detail}`);
      }
    }
    if (command === "compare") {
      const reference = JSON.parse(await readFile(o.reference, "utf8")); result.compare = [];
      for (const n of names) {
        const r = { browser: n, reference: o.reference, ...await attempt(async () => compare(reference, await collect(specs[n], server, 2, m => log(`${n}: ${m}`)))) };
        result.compare.push(r); console.log(r.error ? `\n${n}: not tested. ${r.error}` : `\n${n}: ${r.same} of ${r.total} signals are the same`);
        for (const x of r.rows ?? []) if (x.state !== "same") console.log(`  ${x.key}: ${x.state}`);
      }
    }
    if (command === "proxy") {
      result.proxies = [];
      for (const n of names) for (const p of proxies) {
        if (p === "direct") continue;
        const r = { browser: n, proxy: p, ...await attempt(() => checkProxy(specs[n], config.proxy(p), config.proxyCheck)) };
        result.proxies.push(r); console.log(`${n} via ${p}: ${r.error ? `not tested. ${r.error}` : r.problems.join(" ") || `exit address ${r.exitIp}, no problems found`}`);
      }
      if (!result.proxies.length) throw new Error("Pass --proxy with a name from the config file.");
    }
    if (command === "run") {
      if (!o.scenario) throw new Error("Pass --scenario.");
      const scenario = config.scenario(o.scenario), demoUrl = u => (u.startsWith("demo:") ? server.http("demo") + u.slice(5) : u);
      if (scenario.steps.every(s => !s.goto || s.goto.startsWith("demo:"))) scenario.owned = true;
      await mkdir(o.out, { recursive: true }); result.scenarios = [];
      for (const n of names) for (const p of proxies) {
        const r = { browser: n, proxy: p, name: o.scenario, ...await attempt(async () => ({ steps: await runScenario(specs[n], scenario, { proxy: config.proxy(p), resolveUrl: demoUrl, delayMs: delay * 1000, screenshot: f => join(o.out, `${n}-${p}-${f.replace(/[^\w.-]/g, "_")}`) }) })) };
        for (const s of r.steps ?? []) { if (s.error) s.error = redact(s.error); }
        result.scenarios.push(r); console.log(`\n${o.scenario} in ${n} via ${p}${r.error ? `: not tested. ${r.error}` : ""}`);
        for (const s of r.steps ?? []) console.log(`  ${s.step}. ${s.action} ${JSON.stringify(s.value)}: ${s.error ?? s.stopped ?? s.outcome ?? (s.result !== undefined ? JSON.stringify(s.result) : "done")}${s.added?.length ? `\n       now: ${s.added.slice(0, 5).join(" | ")}` : ""}`);
      }
    }
    if (command === "site" || command === "influence") {
      if (!o.site && !o.url) throw new Error("Pass --site or --url.");
      const site = o.site ? config.site(o.site) : { url: o.url };
      const demo = site.url.startsWith("demo:"); if (demo) site.url = server.http("demo") + site.url.slice(5);
      if (!/^https?:$/.test(new URL(site.url).protocol)) throw new Error("The address must start with http:// or https://.");
      if (!site.owned && delay < 5) throw new Error('--delay must be at least 5 seconds for a site not marked "owned" in the config file.');
      if (!site.owned && runs > 5) throw new Error('--runs can be at most 5 for a site not marked "owned" in the config file.');
      const cells = names.flatMap(n => proxies.map(p => ({ browser: n, spec: specs[n], proxyName: p, proxy: config.proxy(p) }))), delayMs = demo ? 0 : delay * 1000;
      if (command === "site") {
        let reference;
        if (site.reference) {
          reference = cells.find(c => c.browser === site.reference && c.proxyName === "direct");
          if (!reference) cells.unshift(reference = { browser: site.reference, spec: spec(site.reference), proxyName: "direct" });
        }
        await mkdir(o.out, { recursive: true });
        const r = await testSite(site, cells, { runs, delayMs, reference, log, screenshots: o.screenshots && (c => join(o.out, `${c.browser}-${c.proxyName}.png`)) });
        for (const c of r.cells) c.reasons = c.reasons.map(redact);
        result.sites = [r]; console.log(`\n${site.url}`); if (r.skipped || r.warning) console.log("  " + (r.skipped ?? r.warning));
        for (const c of r.cells) { console.log(`  ${c.browser} via ${c.proxy}: ${Object.entries(c.counts).map(([k, v]) => `${k} ${v}`).join(", ")}${c.captcha ? ` (${c.captcha})` : ""}`); for (const x of c.reasons) console.log(`    ${x}`); }
      } else {
        result.influence = [];
        for (const c of cells) {
          const r = { browser: c.browser, proxy: c.proxyName, url: site.url, ...await attempt(() => influence(c.spec, site.url, { runs, delayMs, only: o.only?.split(","), proxy: c.proxy, log })) };
          result.influence.push(r); console.log(`\n${site.url} in ${c.browser} via ${c.proxyName}`);
          if (r.error) { console.log(`  not tested. ${r.error}`); continue; }
          console.log(`  page read: ${Object.keys(r.reads).join(", ") || "none recorded"}`);
          if (r.stopped) console.log("  " + r.stopped); else if (r.noise) console.log("  The unchanged control also differed. Results are unproven.");
          for (const e of r.effects) console.log(`  ${e.name}: ${e.changed ? `${e.gone.length} facts gone, ${e.added.length} new` : "no change seen"}`);
        }
      }
    }
  } finally { server.close(); }
  await mkdir(o.out, { recursive: true });
  await writeFile(join(o.out, "report.json"), JSON.stringify(result, null, 2)); await writeFile(join(o.out, "report.html"), html(result));
  console.log(`\nReport: ${join(o.out, "report.html")}`);
  return 0;
};
main().then(code => process.exit(code), e => { console.error(redact(e.message)); process.exit(1); });
