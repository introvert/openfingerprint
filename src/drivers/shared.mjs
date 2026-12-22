import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
export const sleep = ms => new Promise(r => setTimeout(r, ms));
export class Unsupported extends Error {}

/** JSON messages over a WebSocket, as CDP and WebDriver BiDi both use. */
export class Rpc {
  static open(url) {
    return new Promise((ok, no) => {
      const ws = new WebSocket(url), rpc = new Rpc(ws);
      ws.onopen = () => ok(rpc); ws.onerror = () => no(new Error("Could not connect to the browser."));
    });
  }
  constructor(ws) {
    this.ws = ws; this.next = 0; this.waiting = new Map(); this.listeners = [];
    ws.onmessage = m => {
      const d = JSON.parse(m.data), w = d.id != null && this.waiting.get(d.id);
      if (w) { this.waiting.delete(d.id); clearTimeout(w.timer); d.error ? w.no(new Error(d.message ?? d.error.message ?? d.error)) : w.ok(d.result); }
      else if (d.method) for (const l of this.listeners) l(d);
    };
    ws.onclose = () => { for (const w of this.waiting.values()) { clearTimeout(w.timer); w.no(new Error("The browser closed the connection.")); } this.waiting.clear(); };
  }
  send(method, params = {}, sessionId) {
    return new Promise((ok, no) => {
      if (this.ws.readyState !== 1) return no(new Error("The browser connection is closed."));
      const id = ++this.next, timer = setTimeout(() => { this.waiting.delete(id); no(new Error(`${method} timed out.`)); }, 60000);
      this.waiting.set(id, { ok, no, timer }); this.ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
    });
  }
  on(f) { this.listeners.push(f); }
  close() { this.ws.close(); }
}

/** Starts a browser on a new profile. stop() ends only this process group and deletes the profile. */
export async function launch(file, makeArgs, prepare) {
  const dir = await mkdtemp(join(tmpdir(), "ofp-profile-")), group = process.platform !== "win32";
  await prepare?.(dir);
  const child = spawn(file, makeArgs(dir), { detached: group, stdio: ["ignore", "ignore", "pipe"] });
  let output = "", failure; child.stderr.on("data", d => { output = (output + d).slice(-20000); }); child.on("error", e => { failure = e; });
  const exited = new Promise(r => { child.once("exit", r); child.once("error", r); });
  const stop = async () => {
    await Promise.race([exited, sleep(3000)]);
    try { group ? process.kill(-child.pid, "SIGKILL") : child.kill("SIGKILL"); } catch { /* already gone */ }
    await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }).catch(() => {});
  };
  const until = async (find, what) => {
    for (let i = 0; i < 300; i++) {
      const v = await find(dir, output); if (v) return v;
      if (failure || child.exitCode !== null) break;
      await sleep(100);
    }
    await stop(); throw new Error(`${what} did not start. ${failure?.message ?? output.trim().split("\n").at(-1) ?? ""}`);
  };
  return { stop, until };
}

const PLACES = {
  chrome: { linux: ["google-chrome", "google-chrome-stable"], darwin: ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"], win32: ["Google/Chrome/Application/chrome.exe"] },
  msedge: { linux: ["microsoft-edge"], darwin: ["/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge"], win32: ["Microsoft/Edge/Application/msedge.exe"] },
  firefox: { linux: ["firefox"], darwin: ["/Applications/Firefox.app/Contents/MacOS/firefox"], win32: ["Mozilla Firefox/firefox.exe"] },
};
export function findBrowser(spec, name) {
  if (spec.executablePath) return spec.executablePath;
  const channel = spec.channel ?? name, list = PLACES[channel]?.[process.platform] ?? [];
  const roots = process.platform === "linux" ? process.env.PATH.split(delimiter) : process.platform === "win32" ? [process.env.PROGRAMFILES, process.env["PROGRAMFILES(X86)"], process.env.LOCALAPPDATA].filter(Boolean) : [""];
  const found = list.flatMap(f => roots.map(r => (r ? join(r, f) : f))).find(existsSync);
  if (!found) throw new Error(`Could not find ${channel}. Install it or set "executablePath".`);
  return found;
}

/** Counts requests, so a driver can tell when a page has gone quiet. */
export class Traffic {
  constructor() { this.urls = []; this.open = new Set(); this.last = Date.now(); }
  start(id, url) { this.urls.push(url); this.open.add(id); this.last = Date.now(); }
  end(id) { this.open.delete(id); this.last = Date.now(); }
  async settle(limit = 6000) { const stop = Date.now() + limit; while (Date.now() < stop && (this.open.size || Date.now() - this.last < 500)) await sleep(50); }
}
export const languages = locale => (locale.includes("-") ? `${locale},${locale.split("-")[0]}` : locale);
