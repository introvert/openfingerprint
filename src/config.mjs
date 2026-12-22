import { readFile } from "node:fs/promises";
import { loadPlugins } from "./registry.mjs";

const secrets = new Set();
/** Replaces \${NAME} with the environment variable, and remembers the value so it never reaches a report. */
function resolve(value) {
  if (typeof value === "string") return value.replace(/\$\{(\w+)\}/g, (_, name) => {
    const v = process.env[name];
    if (!v) throw new Error(`Set the environment variable ${name} first.`);
    secrets.add(v); return v;
  });
  if (Array.isArray(value)) return value.map(resolve);
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, resolve(v)]));
  return value;
}
export const redact = text => [...secrets].sort((a, b) => b.length - a.length).reduce((t, s) => t.replaceAll(s, "[hidden]"), String(text));

/** Applies "browsers.chrome.headless=false". The value may be JSON or plain text. */
export function override(raw, text) {
  const at = text.indexOf("="); if (at < 1) throw new Error(`Write --set as path=value, not "${text}".`);
  const path = text.slice(0, at).split("."), last = path.pop(); let value = text.slice(at + 1), node = raw;
  if ([...path, last].includes("__proto__")) throw new Error("That path is not allowed.");
  try { value = JSON.parse(value); } catch { /* plain text */ }
  for (const key of path) node = node[key] ??= {};
  node[last] = value;
}
export async function loadConfig(file, overrides = []) {
  const raw = JSON.parse(await readFile(file, "utf8"));
  for (const text of overrides) override(raw, text);
  await loadPlugins(raw.plugins, file);
  // Resolved only when used, so an unset variable matters only for the entry that needs it.
  const get = (group, name) => {
    if (!raw[group]?.[name]) throw new Error(`"${name}" is not listed under "${group}" in ${file}.`);
    return resolve(raw[group][name]);
  };
  return {
    browser: name => get("browsers", name), site: name => get("sites", name), scenario: name => get("scenarios", name), proxyCheck: raw.proxyCheck ?? {}, collectorUrl: raw.collectorUrl, ruleFiles: raw.ruleFiles ?? [],
    ai: (name = raw.ai?.default) => { if (!name) throw new Error('Choose a model with --model, or set "ai.default" in the config file.'); const m = raw.ai?.models?.[name]; if (!m) throw new Error(`"${name}" is not listed under "ai.models" in ${file}.`); return resolve(m); }, labelled: Object.keys(raw.browsers ?? {}).filter(n => raw.browsers[n].label),
    proxy: name => {
      if (name === "direct") return undefined;
      const p = get("proxies", name);
      for (const v of [p.server, p.username, p.password]) if (v) secrets.add(v);
      return p;
    },
  };
}
