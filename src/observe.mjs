import { withProfile } from "./browser.mjs";
import { accessRecorder, pageFacts } from "./probes.mjs";
export const sleep = ms => new Promise(r => setTimeout(r, ms));
export const shuffle = list => list.map(x => [Math.random(), x]).sort((a, b) => a[0] - b[0]).map(x => x[1]);

/** Loads a page in an open session and describes what came back. waitFor: text that shows the page is complete. */
export async function visit(session, load, { waitFor } = {}) {
  const before = session.requests.length, { status, headers } = await load();
  await session.settle();
  if (waitFor) await session.eval(async (text, limit) => { const end = Date.now() + limit; while (!document.body?.innerText.includes(text) && Date.now() < end) await new Promise(r => setTimeout(r, 100)); }, waitFor, 20000);
  const seen = await session.eval(pageFacts);
  const urls = session.requests.slice(before).filter(u => /^https?:/.test(u)).map(u => new URL(u));
  return { ...seen, facts: new Set([`status: ${status}`, ...seen.facts]), status, headers, hosts: urls.map(u => u.host + u.pathname), contacted: [...new Set(urls.map(u => u.host))], frames: await session.frames() };
}
/** One visit to one page with a clean profile. */
export const observe = (spec, url, { options = {}, script, record, proxy, screenshot, waitFor } = {}) =>
  withProfile(spec, { ...options, ...(proxy ? { proxy } : {}) }, async session => {
    if (script) await session.init(script);
    if (record) await session.init(accessRecorder);
    const v = await visit(session, () => session.goto(url), { waitFor });
    if (screenshot) await session.screenshot(screenshot).catch(() => {});
    return v;
  });
