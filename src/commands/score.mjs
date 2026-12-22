import { loadBaseline } from "../references.mjs";
import { changes, scorecard } from "../rules.mjs";
import { gather } from "./records.mjs";
export default { help: "Which detection rules catch automated and altered browsers, and which wrongly flag people?", async run(ctx) {
  const { records, failed, rules } = await gather(ctx), s = scorecard(records, rules), groups = ["Automated caught", "Altered caught", "People wrongly flagged"], cells = r => [r.automation, r.altered, r.person];
  // People's fingerprints stay in their own files. Only test browsers are kept, so the next run can show what changed.
  const browsers = s.browsers.map((b, i) => (b.label === "person" ? b : { ...b, version: records[i].version, signals: records[i].signals }));
  const warning = !s.people ? "No saved people were given, so wrong flags are unknown. Add captures with --people." : s.people < 20 ? `Only ${s.people} saved ${s.people === 1 ? "person" : "people"}. That is too few to trust the last column.` : null;
  const sections = [
    { title: "Detection rules", notes: [warning, ...failed, "A contradiction flags a browser alone. Hints need two."], columns: ["Rule", "Kind", "Looks for", ...groups], rows: [["All rules together", "", "", ...cells(s.overall)], ...s.rules.map(r => [r.name, r.kind, r.about, ...cells(r)])] },
    { title: "Browsers", columns: ["Browser", "Group", "Verdict", "Why"], rows: browsers.map(b => [b.name, b.label, b.flagged ? "Flagged" : "Not flagged", b.hits.map(h => `${h.name}: ${h.reason}`)]) } ];
  if (ctx.o.baseline) {
    const rows = changes((await loadBaseline(ctx.o.baseline, "score")).browsers, browsers);
    sections.unshift({ title: "Changed since the baseline", notes: [rows.length ? null : "Nothing changed."], columns: ["Browser", "Verdict", "Rules it no longer triggers", "Rules it now triggers", "Signals that changed"], rows: rows.map(r => [r.name, r.verdict, r.lost, r.gained, r.signals]) });
  }
  const wrong = browsers.filter(b => b.flagged === (b.label === "person")).map(b => (b.label === "person" ? `${b.name} is a person but was flagged.` : `${b.name} was not flagged.`));
  return { data: { ...s, browsers, failed }, sections, problems: [...failed, ...wrong] };
} };
