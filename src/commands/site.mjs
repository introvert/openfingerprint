import { join } from "node:path";
import { redact } from "../config.mjs";
import { loadBaseline, loadPages } from "../references.mjs";
import { testSite } from "../site.mjs";
export const LABEL = { ok: "Normal page", challenge: "Human check", blocked: "Blocked", rate_limited: "Rate limited", altered: "Different page", empty: "Empty page", error: "Site error", failed: "Did not load" };
export default { help: "What does a website answer: normal page, human check, block, or a different page?", async run(ctx) {
  const { site, delayMs } = await ctx.target(), cells = ctx.cells(), notes = [];
  for (const cell of [...cells]) {
    // A proxy is compared with the same reference browser through the same proxy, unless the site lists one per proxy.
    const r = site.reference && typeof site.reference === "object" && !Array.isArray(site.reference) ? site.reference[cell.proxyName] ?? site.reference.default : site.reference;
    if (!r) continue;
    const files = [r].flat();
    if (files.every(f => f.endsWith(".json"))) { cell.reference = { name: "a person's saved pages", facts: await loadPages(files, site.url) }; continue; }
    let ref = cells.find(c => c.browser === r && c.proxyName === cell.proxyName);
    if (!ref) cells.push(ref = { browser: r, spec: ctx.spec(r), proxyName: cell.proxyName, proxy: cell.proxy });
    if (ref !== cell) cell.reference = { name: r, cell: ref };
  }
  if (cells.some(c => c.reference?.cell)) notes.push("The reference is an automated browser, so it could receive the same fake page. Saved pages from a person are safer: see capture --page.");
  if (ctx.runs < 5 && site.reference) notes.push("With fewer than 5 visits, A/B tests and other changing parts are easily mistaken for a difference. Treat \"Different page\" as a maybe.");
  const r = await testSite(site, cells, { runs: ctx.runs, delayMs, log: ctx.log, screenshots: ctx.o.screenshots && (c => join(ctx.o.out, `${c.browser}-${c.proxyName}.png`)) });
  for (const c of r.cells) c.reasons = c.reasons.map(redact);
  const sections = [{ title: `How ${site.url} responds`, notes: [r.skipped && `Not tested: ${r.skipped}`, ...(r.skipped ? [] : notes), ...new Set(r.cells.map(c => c.note))], columns: ["Browser", "Proxy", "Responses", "CAPTCHA service seen", "Why"],
    rows: r.cells.map(c => [c.browser, c.proxy, [...Object.entries(c.counts).map(([k, n]) => `${LABEL[k] ?? k}: ${n}`), ...(c.stoppedEarly ? ["Stopped after the refusal"] : [])], c.captcha ?? "none", c.reasons]) }];
  // For your own site: does your protection treat each kind of browser as you intend?
  const labels = [...new Set(r.cells.map(c => c.label).filter(Boolean))];
  if (site.owned && labels.length) sections.push({ title: "Your protection by kind of browser", columns: ["Kind", "Always got the normal page", "Refused at least once"], rows: labels.map(l => {
    const g = r.cells.filter(c => c.label === l), n = f => `${g.filter(f).length} of ${g.length}`;
    return [l, n(c => Object.keys(c.counts).join() === "ok"), n(c => c.counts.challenge || c.counts.blocked || c.counts.rate_limited)]; }) });
  const say = c => Object.entries(c.counts).map(([k, n]) => `${LABEL[k] ?? k}: ${n}`).join(", ");
  if (ctx.o.baseline) {
    const old = (await loadBaseline(ctx.o.baseline, "site")).cells, rows = r.cells.flatMap(c => { const b = old.find(x => x.browser === c.browser && x.proxy === c.proxy); return b && say(b) === say(c) ? [] : [[c.browser, c.proxy, b ? say(b) : "Not tested", say(c)]]; });
    sections.unshift({ title: "Changed since the baseline", notes: [rows.length ? null : "Nothing changed."], columns: ["Browser", "Proxy", "Before", "Now"], rows });
  }
  return { data: r, sections, problems: r.skipped ? [r.skipped] : r.cells.filter(c => Object.keys(c.counts).join() !== "ok").map(c => `${c.browser} via ${c.proxy}: ${say(c)}`) };
} };
