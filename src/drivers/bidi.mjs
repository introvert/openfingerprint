// WebDriver BiDi: the protocol built into released Firefox. No patched build is needed.
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { Rpc, Traffic, Unsupported, findBrowser, languages, launch } from "./shared.mjs";
export const engines = ["firefox"];

function preferences(spec, o) {
  const p = {
    // Keep Firefox's own behaviour: without this the remote agent changes many defaults.
    "remote.prefs.recommended": false,
    "browser.shell.checkDefaultBrowser": false, "browser.aboutwelcome.enabled": false, "browser.startup.homepage_override.mstone": "ignore",
    "datareporting.policy.dataSubmissionEnabled": false, "toolkit.telemetry.reportingpolicy.firstRun": false, "app.update.disabledForTesting": true,
  };
  if (o.locale) p["intl.accept_languages"] = languages(o.locale);
  if (o.userAgent) p["general.useragent.override"] = o.userAgent;
  if (o.colorScheme) p["layout.css.prefers-color-scheme.content-override"] = o.colorScheme === "dark" ? 0 : 1;
  if (o.proxy) {
    const u = new URL(o.proxy.server.includes("://") ? o.proxy.server : `http://${o.proxy.server}`), port = Number(u.port || (u.protocol === "https:" ? 443 : u.protocol.startsWith("socks") ? 1080 : 80));
    if (u.protocol === "https:") throw new Unsupported("The bidi driver supports HTTP and SOCKS proxies, not HTTPS ones.");
    Object.assign(p, { "network.proxy.type": 1, "network.proxy.allow_hijacking_localhost": true, "network.proxy.no_proxies_on": o.proxy.bypass ?? "" },
      u.protocol.startsWith("socks") ? { "network.proxy.socks": u.hostname, "network.proxy.socks_port": port, "network.proxy.socks_version": u.protocol === "socks4:" ? 4 : 5, "network.proxy.socks_remote_dns": true }
        : { "network.proxy.http": u.hostname, "network.proxy.http_port": port, "network.proxy.ssl": u.hostname, "network.proxy.ssl_port": port });
  }
  return { ...p, ...spec.prefs };
}

export async function open(spec, options) {
  const o = { ...spec.context, ...options };
  let rpc, process, url = spec.connect;
  const close = async () => { await rpc?.send(process ? "browser.close" : "session.end").catch(() => {}); rpc?.close(); await process?.stop(); };
  try {
    if (!url) {
      process = await launch(findBrowser(spec, "firefox"), dir => ["--remote-debugging-port=0", "--no-remote", "--profile", dir, ...((spec.headless ?? true) ? ["--headless"] : []), ...(spec.args ?? [])],
        dir => writeFile(join(dir, "user.js"), Object.entries(preferences(spec, o)).map(([k, v]) => `user_pref(${JSON.stringify(k)}, ${JSON.stringify(v)});`).join("\n")));
      url = (await process.until((_, out) => /WebDriver BiDi listening on (ws:\/\/\S+)/.exec(out)?.[1], "Firefox")) + "/session";
    } else if (o.proxy || o.colorScheme) throw new Unsupported("Set the proxy and color scheme on the remote Firefox itself.");
    rpc = await Rpc.open(url);
    const { capabilities } = await rpc.send("session.new", { capabilities: { alwaysMatch: { acceptInsecureCerts: !!o.ignoreHTTPSErrors } } });
    const context = (await rpc.send("browsingContext.create", { type: "tab" })).context, traffic = new Traffic(), state = {}, own = new Set([context]);
    let response = null;
    await rpc.send("session.subscribe", { events: ["browsingContext.contextCreated", "network.beforeRequestSent", "network.responseStarted", "network.responseCompleted", "network.fetchError", "network.authRequired"] });
    if (o.proxy?.username) await rpc.send("network.addIntercept", { phases: ["authRequired"] });
    rpc.on(({ method, params: p }) => {
      const id = p.request?.request;
      if (method === "browsingContext.contextCreated") { if (own.has(p.parent)) own.add(p.context); }
      // Firefox also sends requests of its own, for its start tab and updates. Those are not the website's.
      else if (method === "network.beforeRequestSent") { if (own.has(p.context)) traffic.start(id, p.request.url); }
      else if (method === "network.responseCompleted" || method === "network.fetchError") traffic.end(id);
      else if (method === "network.responseStarted") { if (p.context === context && p.navigation) response = p.response; }
      else if (method === "network.authRequired" && p.isBlocked) rpc.send("network.continueWithAuth", p.response.status === 407 ? { request: id, action: "provideCredentials", credentials: { type: "password", username: o.proxy.username, password: o.proxy.password } } : { request: id, action: "default" }).catch(() => {});
    });
    const calls = {
      timezoneId: v => ["emulation.setTimezoneOverride", { timezone: v }],
      locale: v => ["emulation.setLocaleOverride", { locale: v }],
      userAgent: v => ["emulation.setUserAgentOverride", { userAgent: v }],
      viewport: () => ["browsingContext.setViewport", { viewport: state.viewport, devicePixelRatio: state.deviceScaleFactor }],
    };
    calls.deviceScaleFactor = calls.viewport;
    const set = async change => {
      Object.assign(state, change);
      for (const [key, value] of Object.entries(change)) {
        if (value == null) continue;
        if (!calls[key]) throw new Unsupported(`The bidi driver cannot change ${key} in an open page.`);
        const [method, params] = calls[key](value);
        await rpc.send(method, { ...params, ...(method.startsWith("emulation") ? { contexts: [context] } : { context }) }).catch(e => { throw /unknown command/i.test(e.message) ? new Unsupported(`This Firefox version cannot change ${key}. Update it.`) : e; });
      }
    };
    await set(Object.fromEntries(["timezoneId", "locale", "viewport", "deviceScaleFactor", ...(spec.connect ? ["userAgent"] : [])].filter(k => o[k] != null).map(k => [k, o[k]])));
    const load = async (method, params, timeout = 45000) => {
      response = null; let timer;
      const late = new Promise((_, no) => { timer = setTimeout(() => no(new Error("The page took too long to load.")), timeout); });
      try { await Promise.race([rpc.send(method, { context, wait: "interactive", ...params }), late]); } finally { clearTimeout(timer); }
      return { status: response?.status ?? 0, headers: Object.fromEntries((response?.headers ?? []).map(h => [h.name.toLowerCase(), h.value.value])) };
    };
    const flatten = c => [c.url, ...(c.children ?? []).flatMap(flatten)];
    return {
      version: capabilities.browserVersion ?? "", requests: traffic.urls, close, set,
      init: script => rpc.send("script.addPreloadScript", { functionDeclaration: `() => { ${script}\n }`, contexts: [context] }),
      goto: (u, timeout) => load("browsingContext.navigate", { url: u }, timeout),
      reload: () => load("browsingContext.reload", {}),
      evaluate: async expression => {
        const r = await rpc.send("script.evaluate", { expression, target: { context }, awaitPromise: true });
        if (r.type === "exception") throw new Error(r.exceptionDetails.text);
        return r.result.value;
      },
      settle: () => traffic.settle(),
      frames: async () => (await rpc.send("browsingContext.getTree", { root: context })).contexts.flatMap(flatten),
      screenshot: async path => writeFile(path, Buffer.from((await rpc.send("browsingContext.captureScreenshot", { context })).data, "base64")),
    };
  } catch (e) { await close(); throw e; }
}
