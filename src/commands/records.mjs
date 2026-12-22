// Gathers the labelled browsers that score and suggest work with.
import { readFile } from "node:fs/promises";
import { fingerprint } from "../leaks.mjs";
import { loadFingerprint } from "../references.mjs";
import { rules as extra } from "../registry.mjs";
import { RULES, compileRule } from "../rules.mjs";
export async function gather(ctx) {
  const server = await ctx.server(), records = [], failed = [];
  for (const { name, spec } of ctx.browsers(ctx.config.labelled)) {
    ctx.log(`reading ${name}`); const r = await ctx.attempt(() => fingerprint(spec, server, ctx.config.collectorUrl));
    if (r.error) failed.push(`${name} was not tested: ${r.error}`); else records.push({ name, label: spec.label ?? "automation", version: r.version, signals: r.signals });
  }
  for (const f of ctx.o.people?.split(",") ?? []) records.push({ label: "person", ...await loadFingerprint(f) });
  if (!records.length) throw new Error(failed[0] ?? "Nothing to test.");
  const rules = { ...RULES, ...extra };
  for (const file of ctx.config.ruleFiles) for (const raw of JSON.parse(await readFile(file, "utf8")).rules) rules[raw.name] = compileRule(raw);
  for (const name of ctx.o.ignore?.split(",") ?? []) { if (!rules[name]) throw new Error(`There is no rule called "${name}".`); delete rules[name]; }
  return { records, failed, rules };
}
