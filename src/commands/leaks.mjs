import { buildNote } from "../browser.mjs";
import { analyse, collect } from "../leaks.mjs";
export default { help: "What does each browser reveal, and can a tracker follow it?", async run(ctx) {
  const server = await ctx.server(), data = {}, sections = [];
  for (const { name, spec } of ctx.browsers()) {
    const r = data[name] = await ctx.attempt(async () => analyse(await collect(spec, server, ctx.runs, m => ctx.log(`${name}: ${m}`))));
    if (r.error) { sections.push({ title: `Leaks in ${name}`, notes: [`Not tested: ${r.error}`] }); continue; }
    sections.push({ title: `Leaks in ${name} ${r.version}`, notes: [`${r.findings.length} findings from ${r.runs} fresh profiles.`, buildNote(spec)], columns: ["Severity", "Check", "Signal", "What happened", "Evidence"],
      rows: r.findings.map(f => [f.severity, f.check, f.signal, f.detail, [...new Set(f.values)]]), brief: 4,
      more: { title: "All signals", columns: ["Signal", "Across profiles", "Value"], rows: r.signals.map(s => [s.key, s.state, s.values ?? [s.value]]) } });
  }
  const problems = Object.entries(data).flatMap(([n, r]) => (r.error ? [`${n} was not tested.`] : r.findings.filter(f => f.severity === "high").map(f => `${n}: ${f.signal}. ${f.detail}`)));
  return { data, sections, problems };
} };
