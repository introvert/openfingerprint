import { influence, pick } from "../influence.mjs";
export default { help: "Which signal, or combination, changes what a website shows?", async run(ctx) {
  const { site, delayMs } = await ctx.target(), only = ctx.o.only?.split(","), data = [], sections = [];
  if (!site.owned && !(only?.length <= 3)) throw new Error('For a site not marked "owned", pass --only with at most 3 signals, to keep the number of visits low.');
  ctx.log(`${1 + (Object.keys(pick(only)).length + 1) * ctx.runs} visits per browser and proxy`);
  for (const c of ctx.cells()) {
    const r = { browser: c.browser, proxy: c.proxyName, ...await ctx.attempt(() => influence(c.spec, site.url, { runs: ctx.runs, delayMs, only, proxy: c.proxy, waitFor: site.waitFor, log: ctx.log })) }; data.push(r);
    const title = `What changes ${site.url} in ${c.browser} via ${c.proxyName}`;
    if (r.error || r.stopped) { sections.push({ title, notes: [r.error ? `Not tested: ${r.error}` : r.stopped] }); continue; }
    const cap = a => [...a.slice(0, 12), ...(a.length > 12 ? [`and ${a.length - 12} more in report.json`] : [])];
    sections.push({ title, notes: [`Signals the page read: ${Object.keys(r.reads).join(", ") || "none recorded"}.`, r.noise && `The unchanged control also differed (${r.noise} facts). Treat the rows below as unproven and use more runs.`], columns: ["Signal changed", "Did the site change?", "Disappeared", "Appeared"],
      rows: r.effects.map(e => [e.name, e.changed ? (e.trusted ? "Yes" : "Maybe") : "No change seen", cap(e.gone), cap(e.added)]) });
  }
  return { data, sections };
} };
