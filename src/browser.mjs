import * as playwright from "playwright";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** Playwright's bundled builds differ from released browsers, so their findings need a caveat. */
export const buildNote = spec => spec.connect || spec.channel || spec.executablePath ? null
  : `This is Playwright's own ${spec.engine} build. Confirm findings in the released browser before blaming it.`;

/**
 * Opens a clean browser state, runs fn, then discards it.
 * Local browsers get a new on-disk profile. Remote ones ("connect") get a new context.
 */
export async function withProfile(spec, options, fn) {
  const engine = playwright[spec.engine];
  if (!["chromium", "firefox", "webkit"].includes(spec.engine)) throw new Error(`Unknown engine "${spec.engine}". Use chromium, firefox or webkit.`);
  const contextOptions = { ignoreHTTPSErrors: spec.ignoreHTTPSErrors ?? false, viewport: null, ...spec.context, ...options };
  let context, browser, dir;
  try {
    if (spec.connect) {
      browser = spec.protocol === "playwright" ? await engine.connect(spec.connect) : await engine.connectOverCDP(spec.connect);
      context = await browser.newContext(contextOptions);
    } else {
      dir = await mkdtemp(join(tmpdir(), "ofp-profile-"));
      // Playwright turns off some Chromium features, storage partitioning among them, which would
      // look like a browser leak. Chromium obeys the last --disable-features, so this restores them.
      const args = [...(spec.engine === "chromium" ? ["--disable-features=Translate"] : []), ...(spec.args ?? [])];
      context = await engine.launchPersistentContext(dir, { headless: spec.headless ?? true, channel: spec.channel, executablePath: spec.executablePath, args, ...contextOptions,
        // 5 is Firefox's own default (separate storage per site). Playwright's build ships another value.
        ...(spec.engine === "firefox" ? { firefoxUserPrefs: { "network.cookie.cookieBehavior": 5, ...spec.firefoxUserPrefs } } : {}) });
    }
    if (spec.initScript) await context.addInitScript(spec.initScript);
    return await fn(context);
  } finally {
    await context?.close().catch(() => {});
    await browser?.close().catch(() => {});
    if (dir) await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {});
  }
}
