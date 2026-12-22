import { classify, REFUSED } from "./classify.mjs";
import { observe, shuffle, sleep } from "./observe.mjs";

/** True when robots.txt closes this path to everyone. Unreadable files count as open. */
export function disallowed(robots, path) {
  let applies = false, inAgents = false, best = { length: -1, allow: true };
  for (const raw of robots.split("\n")) {
    const m = /^\s*([\w-]+)\s*:\s*(.*?)\s*$/.exec(raw.replace(/#.*/, "")); if (!m) continue;
    const key = m[1].toLowerCase(), value = m[2];
    if (key === "user-agent") { applies = (inAgents && applies) || value === "*"; inAgents = true; continue; }
    inAgents = false;
    if (!applies || !value || (key !== "allow" && key !== "disallow")) continue;
    const re = new RegExp("^" + value.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\\\$$/, "$"));
    if (re.test(path) && (value.length > best.length || (value.length === best.length && key === "allow"))) best = { length: value.length, allow: key === "allow" };
  }
  return !best.allow;
}

export async function blockedByRobots(url) {
  const robots = await fetch(new URL("/robots.txt", url), { signal: AbortSignal.timeout(10000) }).then(r => (r.ok ? r.text() : ""), () => "");
  return disallowed(robots, url.pathname + url.search);
}

/**
 * Visits a site with every browser and proxy pair, and labels each response.
 * On a site you do not own, a pair that is refused is not sent again, and robots.txt is respected.
 */
export async function testSite(site, cells, { runs, delayMs, reference, screenshots, log = () => {} }) {
  const url = new URL(site.url);
  if (!site.owned) {
    if (await blockedByRobots(url)) return { url: site.url, skipped: "robots.txt closes this page to automated visits.", cells: [] };
  }
  const visits = new Map(cells.map(c => [c, []])), refused = new Set();
  for (let i = 0; i < runs; i++) for (const cell of shuffle(cells)) {
    if (refused.has(cell)) continue;
    if (delayMs) await sleep(delayMs);
    log(`round ${i + 1}/${runs}: ${cell.browser} via ${cell.proxyName}`);
    let v;
    try { v = await observe(cell.spec, site.url, { proxy: cell.proxy, screenshot: i === 0 ? screenshots?.(cell) : undefined }); }
    catch (e) { v = { failure: e.message.split("\n")[0] }; }
    visits.get(cell).push(v);
    if (!site.owned && !v.failure && REFUSED.has(classify(v).outcome)) refused.add(cell);
  }
  const good = reference ? visits.get(reference).filter(v => !v.failure && classify(v, { expect: site.expect }).outcome === "ok") : [];
  // One visit cannot show which parts of a page change by themselves.
  const stable = good.length > 1 ? [...good[0].facts].filter(f => good.every(v => v.facts.has(f))) : undefined;
  return {
    url: site.url, reference: reference ? `${reference.browser} via ${reference.proxyName}` : null,
    warning: reference && !stable ? "The reference browser did not get the normal page at least twice, so altered pages can be found only through \"expect\"." : null,
    cells: cells.map(cell => {
      const results = visits.get(cell).map(v => v.failure ? { outcome: "failed", reasons: [v.failure] } : classify(v, { expect: site.expect, stable }));
      const counts = {}; for (const r of results) counts[r.outcome] = (counts[r.outcome] ?? 0) + 1;
      return { browser: cell.browser, proxy: cell.proxyName, counts, stoppedEarly: refused.has(cell), captcha: results.find(r => r.captcha)?.captcha ?? null, reasons: [...new Set(results.flatMap(r => r.reasons))] };
    }),
  };
}
