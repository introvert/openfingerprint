// Browser-side code. Everything here is sent to the browser as text.

// Runs in the page, in an iframe and in a worker.
export const shared = `
const hash = async data => {
  const bytes = typeof data === "string" ? new TextEncoder().encode(data) : data;
  const d = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(d)].slice(0, 8).map(b => b.toString(16).padStart(2, "0")).join("");
};
const attempt = async (f, ms = 4000) => {
  try { return await Promise.race([f(), new Promise((_, no) => setTimeout(() => no(new Error("timeout")), ms))]) ?? null; }
  catch (e) { return "error:" + e.name; }
};
const makeCanvas = (w, h) => typeof document === "undefined" ? new OffscreenCanvas(w, h) : Object.assign(document.createElement("canvas"), { width: w, height: h });
async function canvasHash() {
  const c = makeCanvas(240, 60), x = c.getContext("2d");
  x.fillStyle = "#f60"; x.fillRect(100, 1, 62, 20);
  x.fillStyle = "#069"; x.font = "15px Arial"; x.fillText("Leak test, \\u{1F603} 123", 2, 20);
  x.fillStyle = "rgba(102,204,0,0.7)"; x.font = "18px serif"; x.fillText("Leak test", 4, 45);
  x.beginPath(); x.arc(200, 30, 20, 0, Math.PI * 2); x.fill();
  return hash(x.getImageData(0, 0, 240, 60).data);
}
async function webgl() {
  const g = makeCanvas(16, 16).getContext("webgl"); if (!g) return null;
  const e = g.getExtension("WEBGL_debug_renderer_info");
  return e ? g.getParameter(e.UNMASKED_VENDOR_WEBGL) + " | " + g.getParameter(e.UNMASKED_RENDERER_WEBGL) : g.getParameter(g.RENDERER);
}
async function common() {
  const n = navigator, o = Intl.DateTimeFormat().resolvedOptions();
  return {
    userAgent: n.userAgent, platform: n.platform, language: n.language, languages: (n.languages || []).join(","),
    cpuCores: n.hardwareConcurrency ?? null, deviceMemory: n.deviceMemory ?? null,
    timezone: o.timeZone, locale: o.locale, timezoneOffset: new Date().getTimezoneOffset(),
    canvas: await attempt(canvasHash), webglRenderer: await attempt(webgl),
  };
}`;

const pageOnly = `
async function audio() {
  const a = new OfflineAudioContext(1, 5000, 44100), o = a.createOscillator(), c = a.createDynamicsCompressor();
  o.type = "triangle"; o.frequency.value = 10000; o.connect(c); c.connect(a.destination); o.start();
  return hash(new Uint8Array((await a.startRendering()).getChannelData(0).slice(4000).buffer));
}
async function fonts() {
  const x = makeCanvas(1, 1).getContext("2d"), text = "mmmmmmmmmmlliWQ@", bases = ["monospace", "serif", "sans-serif"];
  const width = f => { x.font = "72px " + f; return x.measureText(text).width; };
  const base = bases.map(width);
  return ["Arial","Calibri","Cambria","Consolas","Courier New","DejaVu Sans","Fira Code","Futura","Georgia","Gill Sans","Helvetica Neue","Liberation Sans","Menlo","Monaco","Noto Sans","Noto Sans CJK JP","Palatino","Roboto","SF Pro Text","Segoe UI","Tahoma","Times New Roman","Ubuntu","Verdana"]
    .filter(f => bases.some((b, i) => width('"' + f + '",' + b) !== base[i])).join(", ");
}
async function webrtc() {
  if (typeof RTCPeerConnection === "undefined") return null;
  const p = new RTCPeerConnection(), found = new Set(); p.createDataChannel("x");
  const done = new Promise(ok => { p.onicecandidate = e => { if (!e.candidate) return ok(); const a = e.candidate.candidate.split(" ")[4]; if (a) found.add(a); }; setTimeout(ok, 2500); });
  await p.setLocalDescription(await p.createOffer()); await done; p.close();
  return [...found].sort().join(", ");
}
// Which engine really runs, judged by behaviour rather than by name.
const engine = () => CSS.supports("-moz-appearance", "none") ? "gecko" : String(new Error("x").stack).startsWith("Error") ? "blink" : "webkit";
// Built-in functions that a script has replaced.
function changedFunctions() {
  const text = Function.prototype.toString, out = [], native = f => /\\{\\s*\\[native code\\]\\s*\\}\\s*$/.test(text.call(f));
  for (const [name, proto] of [["Navigator", Navigator.prototype], ["Screen", Screen.prototype]]) for (const [key, d] of Object.entries(Object.getOwnPropertyDescriptors(proto))) if (d.get && !native(d.get)) out.push(name + "." + key);
  for (const [name, f] of [["getImageData", CanvasRenderingContext2D.prototype.getImageData], ["toDataURL", HTMLCanvasElement.prototype.toDataURL], ["getParameter", window.WebGLRenderingContext?.prototype.getParameter], ["resolvedOptions", Intl.DateTimeFormat.prototype.resolvedOptions], ["toString", text]]) if (f && !native(f)) out.push(name);
  return out.concat(Object.getOwnPropertyNames(navigator).map(k => "navigator." + k)).join(", ");
}
async function pageExtras() {
  const q = s => matchMedia(s).matches, n = navigator;
  return {
    screen: [screen.width, screen.height, screen.availWidth, screen.availHeight, screen.colorDepth, devicePixelRatio].join("x"),
    audio: await attempt(audio), fonts: await attempt(fonts), webrtcAddresses: await attempt(webrtc),
    engine: engine(), changedFunctions: changedFunctions(), touchPoints: n.maxTouchPoints, automationFlag: n.webdriver ?? null,
    preferences: ["prefers-color-scheme: dark","prefers-reduced-motion: reduce","prefers-contrast: more","color-gamut: p3","dynamic-range: high"].filter(s => q("(" + s + ")")).join("; "),
    clientHints: await attempt(async () => n.userAgentData ? JSON.stringify(await n.userAgentData.getHighEntropyValues(["architecture","bitness","model","platformVersion","fullVersionList"])) : null),
    webgpu: await attempt(async () => { const a = await n.gpu?.requestAdapter(); return a ? [a.info?.vendor, a.info?.architecture].join(" ") : null; }),
    voices: await attempt(async () => { let v = speechSynthesis.getVoices(); if (!v.length) { await new Promise(r => setTimeout(r, 500)); v = speechSynthesis.getVoices(); } return v.length ? v.length + ":" + await hash(v.map(x => x.name).join()) : null; }),
    battery: await attempt(async () => { const b = await n.getBattery?.(); return b ? b.level + "/" + b.charging : null; }),
    network: n.connection ? [n.connection.effectiveType, n.connection.rtt, n.connection.downlink].join("/") : null,
    storageQuota: await attempt(async () => (await n.storage.estimate()).quota),
    math: [Math.tan(-1e300), Math.sinh(1), Math.expm1(1)].join(","),
  };
}`;

export const worker = `${shared}\ncommon().then(v => postMessage(v));`;
const safe = s => s.replaceAll("</", "<\\/");
export const collectorPage = `<!doctype html><meta charset="utf-8"><title>Leak collector</title><script>${safe(shared + pageOnly)}
window.__collect = async () => {
  const page = { ...await common(), ...await pageExtras() };
  const iframe = await attempt(() => new Promise(ok => { addEventListener("message", e => ok(e.data)); document.body.append(Object.assign(document.createElement("iframe"), { src: "/inner" })); }), 12000);
  const workerValues = await attempt(() => new Promise((ok, no) => { const w = new Worker("/worker.js"); w.onmessage = e => ok(e.data); w.onerror = () => no(new Error("worker")); }), 12000);
  const server = await (await fetch("/echo", { cache: "no-store" })).json();
  return { page, iframe, worker: workerValues, server };
};</script><body>`;
export const capturePage = collectorPage.replace("<body>", `<body style="font:18px/1.5 system-ui;max-width:40em;margin:40px auto;padding:0 16px"><h1>Save this browser as a reference</h1>
<p>This stores the browser's fingerprint in a file on this computer. Nothing is sent anywhere else.</p><button style="font:inherit;padding:8px 16px">Save</button> <span></span>
<script>document.querySelector("button").onclick = async () => { const s = document.querySelector("span"); s.textContent = "Reading..."; const r = await fetch("/save", { method: "POST", body: JSON.stringify(await window.__collect()) }); s.textContent = r.ok ? "Saved. You can close this page." : "Could not save."; };</script>`);
export const innerPage = `<!doctype html><script>${safe(shared)} common().then(v => parent.postMessage(v, "*"))</script>`;

// A tracker embedded on two unrelated sites. It stores a random id each way it can and reads it back.
export const trackerPage = `<!doctype html><script>${safe(shared)}
(async () => {
  const id = () => crypto.randomUUID();
  const cookie = await attempt(async () => {
    const get = () => /(?:^|; )tid=([^;]+)/.exec(document.cookie)?.[1];
    if (!get()) document.cookie = "tid=" + id() + "; SameSite=None; Secure; Max-Age=3600; Path=/";
    return get() ?? "blocked";
  });
  const localStorageId = await attempt(async () => { if (!localStorage.tid) localStorage.tid = id(); return localStorage.tid; });
  const indexedDb = await attempt(() => new Promise((ok, no) => {
    const r = indexedDB.open("t", 1); r.onerror = () => no(r.error); r.onupgradeneeded = () => r.result.createObjectStore("s");
    r.onsuccess = () => { const s = r.result.transaction("s", "readwrite").objectStore("s"), g = s.get("id"); g.onsuccess = () => { const v = g.result ?? id(); s.put(v, "id"); ok(v); }; };
  }));
  const cacheStorage = await attempt(async () => { const c = await caches.open("t"), hit = await c.match("/id"); if (hit) return hit.text(); const v = id(); await c.put("/id", new Response(v)); return v; });
  const httpCache = await attempt(async () => (await fetch("/cached-id")).text());
  parent.postMessage({ cookie, localStorage: localStorageId, indexedDb, cacheStorage, httpCache, canvas: await attempt(canvasHash) }, "*");
})();</script>`;
export const hostPage = tracker => `<!doctype html><title>Host site</title><body><script>
window.__tracker = new Promise(ok => addEventListener("message", e => ok(e.data)));
</script><iframe src="${tracker}"></iframe>`;

// Records which identifying APIs a website reads.
export const accessRecorder = `(() => {
  const seen = window.__reads = {}, hit = n => { seen[n] = (seen[n] || 0) + 1; };
  const getter = (proto, prop, name) => { const d = proto && Object.getOwnPropertyDescriptor(proto, prop); if (d?.get && d.configurable) Object.defineProperty(proto, prop, { ...d, get() { hit(name); return d.get.call(this); } }); };
  const method = (proto, prop, name) => { const f = proto?.[prop]; if (typeof f === "function") proto[prop] = function (...a) { hit(name); return f.apply(this, a); }; };
  const N = Navigator.prototype;
  for (const [p, n] of [["userAgent","userAgent"],["platform","platform"],["language","language"],["languages","language"],["hardwareConcurrency","cpuCores"],["deviceMemory","deviceMemory"],["webdriver","automationFlag"],["maxTouchPoints","touchPoints"],["userAgentData","clientHints"],["connection","network"]]) getter(N, p, n);
  for (const p of ["width","height","availWidth","availHeight","colorDepth"]) getter(Screen.prototype, p, "screen");
  method(HTMLCanvasElement.prototype, "toDataURL", "canvas"); method(HTMLCanvasElement.prototype, "toBlob", "canvas");
  method(window.CanvasRenderingContext2D?.prototype, "getImageData", "canvas");
  method(window.WebGLRenderingContext?.prototype, "getParameter", "webgl"); method(window.WebGL2RenderingContext?.prototype, "getParameter", "webgl");
  method(Intl.DateTimeFormat.prototype, "resolvedOptions", "timezone"); method(Date.prototype, "getTimezoneOffset", "timezone");
  method(window.OfflineAudioContext?.prototype, "startRendering", "audio"); method(window.RTCPeerConnection?.prototype, "createOffer", "webrtc");
  method(N, "getBattery", "battery"); method(window.matchMedia ? window : null, "matchMedia", "preferences");
})();`;

// What a page showed: text, links, images and structured data. Query strings are dropped because they often hold random tokens.
export function pageFacts() {
  const facts = new Set(), place = u => { try { const x = new URL(u, location.href); return x.protocol.startsWith("http") ? x.origin + x.pathname : null; } catch { return null; } };
  const add = (kind, v) => { if (v) facts.add(kind + ": " + String(v).trim().slice(0, 300)); };
  const text = document.body?.innerText ?? "", address = location.origin + location.pathname;
  add("address", address); add("title", document.title); add("lang", document.documentElement.lang);
  for (const line of text.split("\n")) if (line.trim()) add("text", line);
  for (const a of document.querySelectorAll("a[href]")) add("link", place(a.href));
  for (const i of document.images) add("image", place(i.currentSrc || i.src));
  const walk = (v, path) => { if (v && typeof v === "object") for (const k of Object.keys(v)) walk(v[k], path ? path + "." + k : k); else add("data", path + " = " + v); };
  for (const s of document.querySelectorAll('script[type="application/ld+json"]')) { try { walk(JSON.parse(s.textContent), ""); } catch { /* not valid data */ } }
  for (const m of document.querySelectorAll('meta[name="description"], meta[property^="og:"], meta[property^="product:"]')) add("data", (m.getAttribute("property") ?? m.name) + " = " + m.content);
  return { title: document.title, lang: document.documentElement.lang, text, address, reads: window.__reads ?? {}, facts: [...facts] };
}
