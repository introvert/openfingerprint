// Plants known leaks and serves pages with known behaviour, then checks that each detector tells them apart.
import http from "node:http";
import { startServer } from "./server.mjs";
import { analyse, collect, fingerprint } from "./leaks.mjs";
import { compare } from "./compare.mjs";
import { influence } from "./influence.mjs";
import { testSite } from "./site.mjs";
import { pageFacts } from "./probes.mjs";
import { RULES, judge } from "./rules.mjs";
import { runScenario } from "./scenario.mjs";
import { withProfile } from "./browser.mjs";
import { checkProxy } from "./proxy.mjs";

// A plain HTTP proxy that marks what passes through it.
const markingProxy = port => new Promise(ok => {
  const p = http.createServer((q, s) => {
    const u = new URL(q.url);
    q.pipe(http.request({ host: "127.0.0.1", port, path: u.pathname + u.search, method: q.method, headers: { ...q.headers, "x-demo-proxy": "1" } }, r => { s.writeHead(r.statusCode, r.headers); r.pipe(s); }).on("error", () => s.destroy()));
  });
  p.listen(0, "127.0.0.1", () => ok(p));
});

export async function selftest(spec) {
  const server = await startServer(), chromium = (spec.engine ?? (spec.driver === "bidi" ? "firefox" : "chromium")) === "chromium", demo = server.http("demo"); let ok = true;
  const check = (name, pass) => { ok &&= !!pass; console.log(`${pass ? "PASS" : "FAIL"}  ${name}`); };
  const has = (r, c, s) => r.findings.some(f => f.check === c && f.signal === s);
  const gather = extra => collect({ ...spec, ...extra, args: [...(spec.args ?? []), ...(extra.args ?? [])] }, server, 3);
  const proxy = await markingProxy(Number(new URL(demo).port));
  try {
    const raw = await gather({}), stock = analyse(raw), ja4 = stock.signals.find(s => s.key === "ja4")?.value;
    for (const f of stock.findings) console.log(`      ${f.severity} ${f.check}/${f.signal}`);
    check("stock: the page and its worker agree on the user agent", !has(stock, "consistency", "userAgent"));
    check(`stock: TLS fingerprint captured (${ja4})`, /^t13d\d{4}h2_/.test(ja4));
    check("stock: worker and iframe both answered", raw.every(r => r.signals.worker?.userAgent && r.signals.iframe?.userAgent));
    if (spec.engine === "firefox" || spec.driver === "bidi") check("stock: partitioned localStorage is not reported", !has(stock, "linkability", "localStorage"));
    if (chromium) {
      check("stock: partitioned localStorage is not reported", !has(stock, "linkability", "localStorage"));
      check("stock: WebRTC address stays hidden", !has(stock, "network", "webrtc"));
    }
    const planted = await gather({ args: chromium ? ["--disable-features=WebRtcHideLocalIpsWithMdns,ThirdPartyStoragePartitioning"] : [],
      initScript: `Object.defineProperty(Navigator.prototype, "hardwareConcurrency", { get: () => 99 });
        const g = CanvasRenderingContext2D.prototype.getImageData; CanvasRenderingContext2D.prototype.getImageData = function (...a) { const d = g.apply(this, a); for (let i = 0; i < 9; i++) d.data[i] = Math.random() * 255; return d; };` });
    const leaky = analyse(planted);
    check("planted: page and worker CPU mismatch found", has(leaky, "consistency", "cpuCores"));
    check("planted: randomised canvas is not called stable", !has(leaky, "exposure", "canvas"));
    if (chromium) {
      check("planted: WebRTC address found", has(leaky, "network", "webrtc"));
      check("planted: unpartitioned localStorage found", has(leaky, "linkability", "localStorage"));
    }
    const diff = compare(raw[0].signals, planted), differs = k => diff.rows.find(r => r.key === k).state !== "same";
    check("compare: a planted CPU value differs from the reference, the TLS fingerprint does not", differs("cpuCores") && !differs("ja4"));

    const normal = { browser: "normal", proxyName: "direct", spec }, tricked = { browser: "tricked", proxyName: "direct", spec: { ...spec, context: { userAgent: "Mozilla/5.0 DecoyMe" } } };
    tricked.reference = { name: "normal", cell: normal };
    const visit = (path, extra = {}, cells = [normal]) => testSite({ url: demo + path, owned: true, ...extra }, cells, { runs: 2, delayMs: 0, });
    const shop = await visit("/shop", {}, [normal, tricked]);
    check("site: the normal shop page is ok despite its random line", shop.cells[0].counts.ok === 2);
    check("site: a wrong price is called altered", shop.cells[1].counts.altered === 2 && shop.cells[1].reasons.some(r => r.includes("$149")));
    check("site: an interstitial is called a challenge", (await visit("/challenge")).cells[0].counts.challenge === 2);
    check("site: a refusal sent with a normal status is called blocked", (await visit("/denied")).cells[0].counts.blocked === 2);
    const login = (await visit("/login")).cells[0];
    check("site: a sign-in page that only contains a CAPTCHA box is ok", login.counts.ok === 2 && login.captcha === "hCaptcha");
    for (const kind of ["word", "link", "image", "data", "late", "none"]) {
      const r = await visit(`/fake/${kind}`, kind === "late" ? { waitFor: "Total" } : {}, [normal, tricked]), want = kind === "none" ? "ok" : "altered";
      check(`site: ${kind === "none" ? "a page with only a random part is ok" : `a fake ${kind} is called altered`} (${r.cells[1].reasons[0] ?? "no difference"})`, r.cells[1].counts[want] === 2 && r.cells[0].counts.ok === 2);
    }
    const saved = []; for (let i = 0; i < 2; i++) saved.push(new Set((await withProfile(spec, {}, async s => { await s.goto(demo + "/fake/word"); return s.eval(pageFacts); })).facts));
    const fooled = await visit("/fake/word", {}, [{ ...tricked, reference: { name: "saved", facts: saved } }]), fair = await visit("/fake/word", {}, [{ ...normal, reference: { name: "saved", facts: saved } }]);
    check("site: saved pages from a person expose a fake and accept the real page", fooled.cells[0].counts.altered === 2 && fair.cells[0].counts.ok === 2);
    // Playwright's WebKit says it runs on a Mac wherever it runs, so on Linux that rule is right to fire.
    check("score: an unchanged browser shows no contradiction except automation", judge(raw[0].signals, RULES).hits.every(h => [...["automationFlag", "headlessName"], ...(spec.engine === "webkit" ? ["systemVsPlatform"] : [])].includes(h.name) || h.kind === "hint"));
    const caught = judge(planted[0].signals, RULES).hits.map(h => h.name);
    check(`score: a browser altered by a script is caught (${caught})`, caught.includes("changedFunctions") && caught.includes("pageVsWorker"));
    const other = chromium ? "Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0" : "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";
    check("score: a browser under a false name is caught", judge((await fingerprint({ ...spec, context: { userAgent: other } }, server)).signals, RULES).hits.some(h => h.name === "engineVsName"));
    const p = await checkProxy(spec, { server: `http://127.0.0.1:${proxy.address().port}` }, { ipUrl: demo + "/ip" });
    check(`proxy: traffic went through it (${p.directIp} to ${p.exitIp})`, p.directIp === "198.51.100.1" && p.exitIp === "203.0.113.7");

    const inf = await influence(spec, demo + "/shop", { runs: 3, delayMs: 0 }), changed = inf.effects.filter(e => e.changed).map(e => e.name).sort().join();
    check(`influence: exactly language, timezone and userAgent matter (got ${changed})`, changed === "language,timezone,userAgent" && inf.noise === 0);
    check("influence: records that the page read cpuCores", inf.reads.cpuCores);

    const combo = await influence(spec, demo + "/combo", { runs: 2, delayMs: 0, only: ["language", "timezone", "language+timezone"] });
    check(`influence: a change that needs two signals together is found (${JSON.stringify(combo.effects.map(e => [e.name, e.gone, e.added]))}, noise ${combo.noise})`, combo.effects.filter(e => e.changed).map(e => e.name).join() === "language+timezone");

    if (chromium || spec.driver === "bidi") {
      const steps = await runScenario(spec, { owned: true, start: { locale: "en-US" }, steps: [{ goto: demo + "/shop" }, { set: { timezoneId: "America/New_York" } }, { reload: true }, { eval: "document.title" }] });
      check(`run: a timezone changed mid-visit changes the price (${steps.find(s => s.error)?.error ?? "no errors"})`, steps[2]?.added?.includes("text: Price $129") && steps[3]?.result === "Shop");
    }
    if (["cdp", "bidi"].includes(spec.driver)) {
      const live = await withProfile(spec, {}, async s => { await s.goto(demo + "/shop"); await s.set({ locale: "de-DE", viewport: { width: 500, height: 700 }, deviceScaleFactor: 2 }); await s.reload(); return s.eval(() => [document.documentElement.lang, new Intl.NumberFormat().resolvedOptions().locale, innerWidth, devicePixelRatio].join()); });
      check(`run: language, size and pixel ratio change in an open page (${live})`, live === "de,de-DE,500,2");
    }
  } finally { server.close(); proxy.close(); proxy.closeAllConnections(); }
  return ok;
}
