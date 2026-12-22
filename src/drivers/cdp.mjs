// Raw Chrome DevTools Protocol: installed Chrome, Edge or Brave with no added feature flags.
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { Rpc, Traffic, Unsupported, findBrowser, languages, launch } from "./shared.mjs";
export const engines = ["chromium"];

async function start(spec, o) {
  if (spec.connect) {
    const url = /^wss?:/.test(spec.connect) ? spec.connect : (await (await fetch(new URL("/json/version", spec.connect))).json()).webSocketDebuggerUrl;
    return { url };
  }
  const p = o.proxy, flags = dir => ["--remote-debugging-port=0", `--user-data-dir=${dir}`, "--no-first-run", "--no-default-browser-check",
    ...((spec.headless ?? true) ? ["--headless=new"] : []), ...(o.locale ? [`--accept-lang=${languages(o.locale)}`] : []),
    ...(p ? [`--proxy-server=${p.server}`, `--proxy-bypass-list=${p.bypass ?? "<-loopback>"}`] : []), ...(spec.args ?? []), "about:blank"];
  const process = await launch(findBrowser(spec, "chrome"), flags);
  const [port, path] = await process.until(dir => readFile(join(dir, "DevToolsActivePort"), "utf8").then(t => t.split("\n").length > 1 && t.trim().split("\n"), () => null), "The browser");
  return { url: `ws://127.0.0.1:${port}${path}`, process };
}

export async function open(spec, options) {
  const o = { ...spec.context, ...options }, { url, process } = await start(spec, o);
  let rpc, contextId;
  const close = async () => {
    if (contextId) await rpc.send("Target.disposeBrowserContext", { browserContextId: contextId }).catch(() => {});
    else if (process) await rpc?.send("Browser.close").catch(() => {});
    rpc?.close(); await process?.stop();
  };
  try {
    rpc = await Rpc.open(url);
    const version = await rpc.send("Browser.getVersion"), traffic = new Traffic();
    if (spec.connect) ({ browserContextId: contextId } = await rpc.send("Target.createBrowserContext", o.proxy ? { proxyServer: o.proxy.server, proxyBypassList: o.proxy.bypass ?? "<-loopback>" } : {}));
    const { targetId } = await rpc.send("Target.createTarget", { url: "about:blank", ...(contextId ? { browserContextId: contextId } : {}) });
    const { sessionId: main } = await rpc.send("Target.attachToTarget", { targetId, flatten: true });
    const sessions = new Map([[main, "page"]]), scripts = [], state = {}, frameUrls = new Map();
    let response = null, onReady = null;
    const send = (method, params) => rpc.send(method, params, main);

    // Each entry turns one setting into protocol calls. They run at launch and at any later moment.
    const calls = {
      ignoreHTTPSErrors: v => [["Security.setIgnoreCertificateErrors", { ignore: v }]],
      timezoneId: v => [["Emulation.setTimezoneOverride", { timezoneId: v }]],
      colorScheme: v => [["Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: v }] }]],
      viewport: () => [["Emulation.setDeviceMetricsOverride", { width: state.viewport?.width ?? 0, height: state.viewport?.height ?? 0, deviceScaleFactor: state.deviceScaleFactor ?? 0, mobile: false }]],
      userAgent: () => [["Emulation.setUserAgentOverride", { userAgent: state.userAgent ?? version.userAgent, ...(state.liveLocale ? { acceptLanguage: languages(state.locale) } : {}), ...(state.hints && !state.userAgent ? { userAgentMetadata: state.hints } : {}) }]],
      locale: v => [["Emulation.setLocaleOverride", { locale: v }], ...(state.liveLocale ? calls.userAgent() : [])],
    };
    calls.deviceScaleFactor = calls.viewport;
    const apply = async (change, session, kind) => {
      for (const [key, value] of Object.entries(change)) {
        if (value == null || !calls[key]) continue;
        for (const [method, params] of calls[key](value)) {
          const sent = rpc.send(method, params, session);
          // Frames and workers support fewer settings and inherit the rest from the page.
          await (kind === "page" ? sent : sent.catch(() => {}));
        }
      }
    };
    const prepare = async (session, kind) => {
      const quiet = (m, p) => rpc.send(m, p, session).catch(() => {});
      await quiet("Network.enable");
      if (o.proxy?.username) await quiet("Fetch.enable", { handleAuthRequests: true });
      await quiet("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: true, flatten: true });
      if (kind !== "worker") { await quiet("Page.enable"); for (const source of scripts) await quiet("Page.addScriptToEvaluateOnNewDocument", { source }); }
      await apply(state, session, kind);
    };
    rpc.on(({ method, params, sessionId }) => {
      if (!sessions.has(sessionId)) return;
      if (method === "Target.attachedToTarget") {
        const kind = params.targetInfo.type === "iframe" ? "iframe" : "worker"; sessions.set(params.sessionId, kind);
        prepare(params.sessionId, kind).finally(() => rpc.send("Runtime.runIfWaitingForDebugger", {}, params.sessionId).catch(() => {}));
      } else if (method === "Target.detachedFromTarget") sessions.delete(params.sessionId);
      else if (method === "Network.requestWillBeSent") traffic.start(params.requestId, params.request.url);
      else if (method === "Network.loadingFinished" || method === "Network.loadingFailed") traffic.end(params.requestId);
      else if (method === "Network.responseReceived") { if (sessionId === main && params.type === "Document" && params.frameId === targetId) response = params.response; }
      else if (method === "Page.frameNavigated") frameUrls.set(params.frame.id, params.frame.url);
      else if (method === "Page.frameDetached" && params.reason !== "swap") frameUrls.delete(params.frameId);
      else if (method === "Page.domContentEventFired" && sessionId === main) onReady?.();
      else if (method === "Fetch.requestPaused") rpc.send("Fetch.continueRequest", { requestId: params.requestId }, sessionId).catch(() => {});
      else if (method === "Fetch.authRequired") rpc.send("Fetch.continueWithAuth", { requestId: params.requestId, authChallengeResponse: params.authChallenge.source === "Proxy" ? { response: "ProvideCredentials", username: o.proxy.username, password: o.proxy.password } : { response: "Default" } }, sessionId).catch(() => {});
    });
    for (const k of Object.keys(calls)) if (o[k] != null) state[k] = o[k];
    if (spec.connect && o.locale) state.liveLocale = true;
    await prepare(main, "page");

    const load = async (go, timeout = 45000) => {
      response = null; let timer;
      const ready = new Promise((ok, no) => { onReady = ok; timer = setTimeout(() => no(new Error("The page took too long to load.")), timeout); }); ready.catch(() => {});
      try { const r = await go(); if (r?.errorText) throw new Error(r.errorText); await ready; } finally { clearTimeout(timer); onReady = null; }
      return { status: response?.status ?? 0, headers: Object.fromEntries(Object.entries(response?.headers ?? {}).map(([k, v]) => [k.toLowerCase(), v])) };
    };
    const evaluate = async expression => {
      const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
      return r.result.value;
    };
    return {
      version: version.product.split("/")[1], requests: traffic.urls, close, evaluate,
      init: async source => { scripts.push(source); await send("Page.addScriptToEvaluateOnNewDocument", { source }); },
      goto: (u, timeout) => load(() => send("Page.navigate", { url: u }), timeout),
      reload: () => load(() => send("Page.reload")),
      settle: () => traffic.settle(),
      frames: async () => [...frameUrls.values()],
      screenshot: async path => writeFile(path, Buffer.from((await send("Page.captureScreenshot")).data, "base64")),
      async set(change) {
        for (const key of Object.keys(change)) if (!calls[key]) throw new Unsupported(`The cdp driver cannot change ${key} in an open page.`);
        if (change.locale) {
          state.liveLocale = true;
          // Overriding the language also resets client hints, so put the browser's own values back.
          state.hints ??= await evaluate(`(async () => { const d = navigator.userAgentData; if (!d) return null; const h = await d.getHighEntropyValues(["architecture","bitness","model","platformVersion","fullVersionList","wow64"]); return { ...h, brands: d.brands, mobile: d.mobile, platform: d.platform }; })()`).catch(() => null);
        }
        Object.assign(state, change);
        for (const [session, kind] of sessions) await apply(change, session, kind);
      },
    };
  } catch (e) { await close(); throw e; }
}
