import { randomUUID } from "node:crypto";
import { withProfile } from "./browser.mjs";
import { probes } from "./registry.mjs";

const bad = v => v === null || v === undefined || v === "" || v === "blocked" || String(v).startsWith("error:");
const same = list => list.every(v => v === list[0]);
const DETAILED = new Set(["canvas", "webglRenderer", "audio", "fonts", "screen", "clientHints", "voices", "webgpu", "storageQuota"]);
const VOLATILE = new Set(["battery", "network"]);

async function readSignals(session, base) {
  await session.goto(base + "/collect");
  const signals = await session.eval(() => window.__collect());
  for (const [name, probe] of Object.entries(probes)) signals.page[name] = await session.eval(probe).catch(e => "error:" + e.message.split("\n")[0]);
  return signals;
}
/** Only the fingerprint. A remote browser needs a collector it can reach: see the serve command. */
export function fingerprint(spec, server, collectorUrl) {
  if (spec.connect && !collectorUrl) throw new Error('A remote browser cannot reach this computer. Run "serve" on a public machine and set "collectorUrl" in the config file.');
  return withProfile(spec, { ignoreHTTPSErrors: true }, async session => ({ version: session.version, signals: await readSignals(session, spec.connect ? collectorUrl.replace(/\/$/, "") : server.https("site-a")) }));
}
export async function collect(spec, server, runs, log = () => {}) {
  if (spec.connect) throw new Error("Tracking tests need a local browser. For a remote one, use compare, score, site or influence.");
  const out = [];
  for (let i = 0; i < runs; i++) {
    log(`run ${i + 1}/${runs}`);
    out.push(await withProfile(spec, { ignoreHTTPSErrors: true }, async session => {
      const run = randomUUID();
      const signals = await readSignals(session, server.https("site-a"));
      const visit = async (base, site) => {
        await session.goto(`${base(site)}/visit/private-path?run=${run}&secret=SECRET`);
        return session.eval(() => Promise.race([window.__tracker, new Promise(r => setTimeout(() => r({}), 20000))]));
      };
      const a = await visit(server.https, "site-a"), referer = server.referers.get(run), b = await visit(server.https, "site-b");
      // Certificate exceptions can disable the HTTP cache, so that probe uses plain HTTP.
      const ca = await visit(server.http, "site-a"), cb = await visit(server.http, "site-b");
      a.httpCache = ca.httpCache; b.httpCache = cb.httpCache;
      return { version: session.version, signals, a, b, referer };
    }));
  }
  return out;
}

export function analyse(runs) {
  const findings = [], add = (check, signal, severity, detail, values) => findings.push({ check, signal, severity, detail, values });
  const need = runs.length;

  // Linkability: an id must match across sites in every profile, and differ between profiles (the control).
  for (const m of ["cookie", "localStorage", "indexedDb", "cacheStorage", "httpCache"]) {
    const a = runs.map(r => r.a[m]), b = runs.map(r => r.b[m]);
    if (need > 1 && a.every((v, i) => !bad(v) && v === b[i]) && new Set(a).size === need)
      add("linkability", m, "high", `A tracker embedded on two unrelated sites read the same ${m} id on both, in ${need}/${need} fresh profiles.`, a);
  }
  if (runs.every(r => r.referer?.includes("SECRET"))) add("linkability", "referer", "high", "The full page address, including its query string, was sent to a third party.", runs.map(r => r.referer));

  const ips = runs.map(r => String(r.signals.page.webrtcAddresses ?? "").split(", ").filter(a => /^[\d.]+$|:/.test(a) && a !== "0.0.0.0"));
  if (ips.every(l => l.length)) add("network", "webrtc", "high", "WebRTC revealed a raw IP address without asking permission.", ips.map(l => l.join(", ")));

  // Consistency: the same question must have the same answer everywhere, in every run.
  for (const key of Object.keys(runs[0].signals.iframe ?? {})) for (const where of ["iframe", "worker"]) {
    const pairs = runs.map(r => [r.signals.page[key], r.signals[where]?.[key]]);
    if (pairs.every(([p, o]) => !bad(p) && !bad(o) && p !== o))
      add("consistency", key, "medium", `The page and the ${where} disagree.`, pairs.map(p => p.join("  vs  ")));
  }
  if (runs.every(r => r.signals.page.userAgent !== r.signals.server.userAgent)) add("consistency", "userAgent", "medium", "JavaScript and the HTTP header disagree.", runs.map(r => `${r.signals.page.userAgent}  vs  ${r.signals.server.userAgent}`));
  const headerLang = r => r.signals.server.acceptLanguage?.split(",")[0].split(";")[0];
  if (runs.every(r => headerLang(r) && headerLang(r) !== r.signals.page.language)) add("consistency", "language", "medium", "JavaScript and the Accept-Language header disagree.", runs.map(r => `${r.signals.page.language}  vs  ${headerLang(r)}`));

  // Exposure: does the value survive a fresh profile and relaunch?
  const signals = [];
  const all = runs.map(r => ({ ...r.signals.page, ja4: r.signals.server.ja4, http2Settings: r.signals.server.http2Settings, headerOrder: r.signals.server.headerOrder }));
  for (const key of Object.keys(all[0])) {
    if (key === "webrtcAddresses") continue;
    const values = all.map(r => r[key]);
    const state = values.every(bad) ? "not exposed" : need < 2 ? "seen once" : same(values) ? "stable" : "changes";
    signals.push({ key, state, value: values[0], values: same(values) ? undefined : values });
    if (state === "stable" && DETAILED.has(key) && !VOLATILE.has(key)) add("exposure", key, "low", `Detailed value unchanged across ${need} fresh profiles, so clearing cookies does not reset it.`, [values[0]]);
  }
  const order = { high: 0, medium: 1, low: 2 };
  findings.sort((x, y) => order[x.severity] - order[y.severity]);
  return { version: runs[0].version, runs: need, findings, signals };
}
