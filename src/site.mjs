import { classify, REFUSED } from "./classify.mjs";
import { explain, separated } from "./evidence.mjs";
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
 * Each cell may carry a reference: { name, cell } for another browser, or { name, facts } for pages a person saved.
 * On a site you do not own, a pair that is refused is not sent again, and robots.txt is respected.
 */
export async function testSite(site, cells, { runs, delayMs, screenshots, log = () => {} }) {
  if (!site.owned && await blockedByRobots(new URL(site.url))) return { url: site.url, skipped: "robots.txt closes this page to automated visits.", cells: [] };
  const seen = new Map(cells.map(c => [c, []])), refused = new Set();
  for (let i = 0; i < runs; i++) for (const cell of shuffle(cells)) {
    if (refused.has(cell)) continue;
    if (delayMs) await sleep(delayMs);
    log(`round ${i + 1}/${runs}: ${cell.browser} via ${cell.proxyName}`);
    let v, r;
    try { v = await observe(cell.spec, site.url, { proxy: cell.proxy, waitFor: site.waitFor, screenshot: i === 0 ? screenshots?.(cell) : undefined }); r = classify(v, { expect: site.expect }); }
    catch (e) { r = { outcome: "failed", reasons: [e.message.split("\n")[0]] }; }
    seen.get(cell).push({ ...r, facts: v?.facts });
    if (!site.owned && REFUSED.has(r.outcome)) refused.add(cell);
  }
  return { url: site.url, cells: cells.map(cell => {
    const visits = seen.get(cell), pages = visits.filter(v => ["ok", "altered"].includes(v.outcome)), ref = cell.reference;
    let differences = [], note = null;
    if (ref) {
      const saved = !!ref.facts, normal = ref.facts ?? seen.get(ref.cell).filter(v => v.outcome === "ok").map(v => v.facts);
      // One visit cannot show which parts of a page change by themselves.
      if (normal.length < 2) note = `${ref.name} gave fewer than two normal pages, so there is nothing to compare with.`;
      else if (pages.length < 2) note = pages.length ? "Too few pages loaded to compare." : null;
      else {
        const skip = f => !(saved && f.startsWith("status: ")), d = separated(normal, pages.map(v => v.facts));
        differences = explain({ gone: d.gone.filter(skip), added: d.added.filter(skip) });
        if (differences.length) for (const v of pages) v.outcome = "altered";
      }
    }
    const counts = {}; for (const v of visits) counts[v.outcome] = (counts[v.outcome] ?? 0) + 1;
    return { browser: cell.browser, proxy: cell.proxyName, label: cell.spec.label ?? null, reference: ref?.name ?? null, note, counts, stoppedEarly: refused.has(cell),
      captcha: visits.find(v => v.captcha)?.captcha ?? null, reasons: [...new Set([...visits.flatMap(v => v.reasons), ...differences])] };
  }) };
}
