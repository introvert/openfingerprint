import { compare } from "../compare.mjs";
import { fingerprint } from "../leaks.mjs";
import { loadFingerprint } from "../references.mjs";
export default { help: "How does each browser differ from a saved reference, such as a person or an older version?", async run(ctx) {
  const reference = await loadFingerprint(ctx.o.reference), server = await ctx.server(), data = [], sections = [];
  for (const { name, spec } of ctx.browsers()) {
    const r = await ctx.attempt(async () => { const all = []; for (let i = 0; i < 2; i++) all.push(await fingerprint(spec, server, ctx.config.collectorUrl)); return compare(reference.signals, all); });
    data.push({ browser: name, ...r });
    sections.push({ title: `${name} compared with ${reference.name}`, notes: [r.error ? `Not tested: ${r.error}` : `${r.same} of ${r.total} signals are the same.`], ...(r.error ? {} : { columns: ["Signal", "Result", "Reference", "Tested browser"], rows: r.rows.filter(x => x.state !== "same").map(x => [x.key, x.state, [x.reference], x.got]) }) });
  }
  return { data, sections, problems: data.filter(d => d.error || d.same < d.total).map(d => (d.error ? `${d.browser} was not tested.` : `${d.browser} differs in ${d.total - d.same} signals.`)) };
} };
