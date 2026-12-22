// Runs written steps in one open browser. Any setting can change between two steps.
import { withProfile } from "./browser.mjs";
import { classify, REFUSED } from "./classify.mjs";
import { sleep, visit } from "./observe.mjs";
import { blockedByRobots } from "./site.mjs";

export async function runScenario(spec, scenario, { proxy, resolveUrl = u => u, screenshot, delayMs = 5000 } = {}) {
  const log = []; let previous, loads = 0;
  await withProfile(spec, { ...scenario.start, ...(proxy ? { proxy } : {}) }, async session => {
    for (const [index, step] of scenario.steps.entries()) {
      const [action, value] = Object.entries(step)[0], entry = { step: index + 1, action, value }; log.push(entry);
      try {
        if (action === "goto" || action === "reload") {
          if (!scenario.owned && loads++) await sleep(Math.max(5000, delayMs));
          const url = action === "goto" && resolveUrl(value);
          if (url && !scenario.owned && await blockedByRobots(new URL(url))) { entry.stopped = "robots.txt closes this page to automated visits."; break; }
          const v = await visit(session, () => (url ? session.goto(url) : session.reload()), { waitFor: step.waitFor }), c = classify(v, { expect: step.expect });
          Object.assign(entry, { outcome: c.outcome, captcha: c.captcha, reasons: c.reasons });
          if (previous) { entry.gone = [...previous].filter(f => !v.facts.has(f)); entry.added = [...v.facts].filter(f => !previous.has(f)); }
          previous = v.facts;
          if (!scenario.owned && REFUSED.has(c.outcome)) { entry.stopped = "The site refused the visit, so the scenario ended."; break; }
        } else if (action === "set") await session.set(value);
        else if (action === "wait") await sleep(value * 1000);
        else if (action === "eval") entry.result = await session.eval(`() => (${value})`);
        else if (action === "screenshot") await session.screenshot(screenshot ? screenshot(value) : value);
        else throw new Error(`Unknown step "${action}". Use goto, reload, set, wait, eval or screenshot.`);
      } catch (e) { entry.error = e.message.split("\n")[0]; break; }
    }
  });
  return log;
}
