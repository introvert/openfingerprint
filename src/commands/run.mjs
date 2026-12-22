import { join } from "node:path";
import { redact } from "../config.mjs";
import { runScenario } from "../scenario.mjs";
import { LABEL } from "./site.mjs";
export default { help: "Follow a scenario's steps in one open browser, changing settings on the way.", async run(ctx) {
  if (!ctx.o.scenario) throw new Error("Pass --scenario.");
  const scenario = ctx.config.scenario(ctx.o.scenario), base = (await ctx.server()).http("demo"), data = [], sections = [];
  if (scenario.steps.every(s => !s.goto || s.goto.startsWith("demo:"))) scenario.owned = true;
  for (const c of ctx.cells()) {
    const r = await ctx.attempt(async () => ({ steps: await runScenario(c.spec, scenario, { proxy: c.proxy, resolveUrl: u => (u.startsWith("demo:") ? base + u.slice(5) : u), delayMs: ctx.delayMs, screenshot: f => join(ctx.o.out, `${c.browser}-${c.proxyName}-${f.replace(/[^\w.-]/g, "_")}`) }) }));
    data.push({ browser: c.browser, proxy: c.proxyName, ...r });
    sections.push({ title: `${ctx.o.scenario} in ${c.browser} via ${c.proxyName}`, notes: [r.error && `Not tested: ${r.error}`], columns: ["Step", "Action", "Result", "Disappeared", "Appeared"],
      rows: (r.steps ?? []).map(s => [String(s.step), `${s.action} ${JSON.stringify(s.value)}`, redact(s.error ?? s.stopped ?? LABEL[s.outcome] ?? s.outcome ?? (s.result !== undefined ? JSON.stringify(s.result) : "Done")), s.gone ?? [], s.added ?? []]) });
  }
  return { data, sections };
} };
