import { withProfile } from "./browser.mjs";
import { accessRecorder } from "./probes.mjs";
export const sleep = ms => new Promise(r => setTimeout(r, ms));
export const shuffle = list => list.map(x => [Math.random(), x]).sort((a, b) => a[0] - b[0]).map(x => x[1]);

/** One visit to one page with a clean profile. */
export async function observe(spec, url, { options = {}, script, record, proxy, screenshot } = {}) {
  return withProfile(spec, { ...options, ...(proxy ? { proxy } : {}) }, async context => {
    if (script) await context.addInitScript(script);
    if (record) await context.addInitScript(accessRecorder);
    const page = await context.newPage(), hosts = new Set(), requests = [];
    page.on("request", r => { try { const u = new URL(r.url()); if (u.protocol.startsWith("http")) { hosts.add(u.host); requests.push(u.host + u.pathname); } } catch { /* not a web address */ } });
    const response = await page.goto(url, { waitUntil: "domcontentloaded", timeout: 45000 });
    await page.waitForLoadState("networkidle", { timeout: 6000 }).catch(() => {});
    const seen = await page.evaluate(() => ({ title: document.title, lang: document.documentElement.lang, text: document.body?.innerText ?? "", reads: window.__reads ?? {} }));
    const at = new URL(page.url()), status = response?.status() ?? 0;
    const facts = new Set([`status: ${status}`, `address: ${at.origin}${at.pathname}`, `title: ${seen.title}`, `lang: ${seen.lang}`]);
    for (const line of seen.text.split("\n")) if (line.trim()) facts.add(`text: ${line.trim().slice(0, 200)}`);
    if (screenshot) await page.screenshot({ path: screenshot }).catch(() => {});
    return { ...seen, status, headers: response?.headers() ?? {}, hosts: [...requests], frames: page.frames().map(f => f.url()), contacted: [...hosts], facts };
  });
}
