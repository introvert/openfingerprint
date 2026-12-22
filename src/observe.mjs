import { withProfile } from "./browser.mjs";
import { accessRecorder } from "./probes.mjs";
export const sleep = ms => new Promise(r => setTimeout(r, ms));
export const shuffle = list => list.map(x => [Math.random(), x]).sort((a, b) => a[0] - b[0]).map(x => x[1]);

/** Loads a page in an open session and describes what came back. */
export async function visit(session, load) {
  const before = session.requests.length, { status, headers } = await load();
  await session.settle();
  const seen = await session.eval(() => ({ title: document.title, lang: document.documentElement.lang, text: document.body?.innerText ?? "", reads: window.__reads ?? {}, address: location.origin + location.pathname }));
  const facts = new Set([`status: ${status}`, `address: ${seen.address}`, `title: ${seen.title}`, `lang: ${seen.lang}`]);
  for (const line of seen.text.split("\n")) if (line.trim()) facts.add(`text: ${line.trim().slice(0, 200)}`);
  const urls = session.requests.slice(before).filter(u => /^https?:/.test(u)).map(u => new URL(u));
  return { ...seen, status, headers, hosts: urls.map(u => u.host + u.pathname), contacted: [...new Set(urls.map(u => u.host))], frames: await session.frames(), facts };
}
/** One visit to one page with a clean profile. */
export const observe = (spec, url, { options = {}, script, record, proxy, screenshot } = {}) =>
  withProfile(spec, { ...options, ...(proxy ? { proxy } : {}) }, async session => {
    if (script) await session.init(script);
    if (record) await session.init(accessRecorder);
    const v = await visit(session, () => session.goto(url));
    if (screenshot) await session.screenshot(screenshot).catch(() => {});
    return v;
  });
