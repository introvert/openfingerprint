// Playwright: all three engines, including WebKit.
import * as playwright from "playwright";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Unsupported } from "./shared.mjs";
export const engines = ["chromium", "firefox", "webkit"];

export async function open(spec, options) {
  const engine = playwright[spec.engine], o = { viewport: null, ...spec.context, ...options };
  let context, browser, dir;
  const close = async () => {
    await context?.close().catch(() => {}); await browser?.close().catch(() => {});
    if (dir) await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {});
  };
  try {
    if (spec.connect) {
      browser = spec.protocol === "playwright" ? await engine.connect(spec.connect) : await engine.connectOverCDP(spec.connect);
      context = await browser.newContext(o);
    } else {
      dir = await mkdtemp(join(tmpdir(), "ofp-profile-"));
      // Playwright turns off some Chromium features, storage partitioning among them, which would
      // look like a browser leak. Chromium obeys the last --disable-features, so this restores them.
      const args = [...(spec.engine === "chromium" ? ["--disable-features=Translate"] : []), ...(spec.args ?? [])];
      context = await engine.launchPersistentContext(dir, { headless: spec.headless ?? true, channel: spec.channel, executablePath: spec.executablePath, args, ...o,
        // 5 is Firefox's own default (separate storage per site). Playwright's build ships another value.
        ...(spec.engine === "firefox" ? { firefoxUserPrefs: { "network.cookie.cookieBehavior": 5, ...spec.prefs } } : {}) });
    }
    const page = await context.newPage(), requests = [];
    page.on("request", r => requests.push(r.url()));
    let cdp;
    const load = async go => { const r = await go(); return { status: r?.status() ?? 0, headers: r?.headers() ?? {} }; };
    const how = timeout => ({ waitUntil: "domcontentloaded", timeout });
    return {
      version: (browser ?? context.browser())?.version() ?? "", requests, close,
      init: script => context.addInitScript(script),
      goto: (url, timeout = 45000) => load(() => page.goto(url, how(timeout))),
      reload: () => load(() => page.reload(how(45000))),
      evaluate: code => page.evaluate(code),
      settle: () => page.waitForLoadState("networkidle", { timeout: 6000 }).catch(() => {}),
      frames: async () => page.frames().map(f => f.url()),
      screenshot: path => page.screenshot({ path }),
      async set(change) {
        for (const [key, value] of Object.entries(change)) {
          if (key === "viewport") { await page.setViewportSize(value); continue; }
          if (key === "colorScheme") { await page.emulateMedia({ colorScheme: value }); continue; }
          if (spec.engine !== "chromium") throw new Unsupported(`Playwright cannot change ${key} in an open ${spec.engine} page.`);
          cdp ??= await context.newCDPSession(page);
          if (key === "timezoneId") await cdp.send("Emulation.setTimezoneOverride", { timezoneId: value });
          else if (key === "userAgent") await cdp.send("Emulation.setUserAgentOverride", { userAgent: value });
          else throw new Unsupported(`Playwright cannot change ${key} in an open page. Use the cdp driver.`);
        }
      },
    };
  } catch (e) { await close(); throw e; }
}
