import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { mergeRules, suggest } from "../suggest.mjs";
import { gather } from "./records.mjs";
export default { help: "Ask an AI model for new detection rules, and keep only those that pass a test.", async run(ctx) {
  const ai = ctx.config.ai(ctx.o.model), { records, failed, rules } = await gather(ctx), r = await suggest(records, rules, ai), kept = r.tested.filter(t => t.kept);
  if (kept.length) { await mkdir(dirname(ctx.o.save), { recursive: true }); 
    const old = await readFile(ctx.o.save, "utf8").then(t => JSON.parse(t).rules, e => { if (e.code === "ENOENT") return []; throw e; });
    await writeFile(ctx.o.save, JSON.stringify({ rules: mergeRules(old, kept.map(t => t.rule)) }, null, 2) + "\n"); }
  const u = r.usage, notes = [...failed, !r.missed ? "The current rules already catch every test browser, so no AI was used. Add a browser they miss, or leave rules out with --ignore." : r.fromDisk ? "Answered from the local cache. No tokens were used." : `${ai.model} used ${u.input} input tokens (${u.cached} from its cache) and ${u.output} output tokens.`,
    r.missed && (r.heldBack ? `Tested on ${r.heldBack} people the AI did not see.` : "Fewer than 4 saved people, so the AI saw all of them. Test the rules on more people before using them."),
    kept.length && `Added to ${ctx.o.save}; earlier rules there are kept. Add that file to "ruleFiles" in the config file to use it.`];
  return { data: r, sections: [{ title: "Suggested detection rules", notes, columns: ["Rule", "Looks for", "Missed browsers caught", "People wrongly flagged", "Result"], rows: r.tested.map(t => [String(t.rule?.name), String(t.rule?.about ?? ""), t.caught ?? "", t.wrong ?? "", t.error ? `Invalid: ${t.error}` : t.kept ? "Kept" : "Rejected"]) }] };
} };
