import { readFile } from "node:fs/promises";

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

export async function loadConfig(file) {
  const raw = JSON.parse(await readFile(file, "utf8"));
  // Resolved only when used, so an unset variable matters only for the entry that needs it.
  const get = (group, name) => {
    if (!raw[group]?.[name]) throw new Error(`"${name}" is not listed under "${group}" in ${file}.`);
    return resolve(raw[group][name]);
  };
  return {
    browser: name => get("browsers", name), site: name => get("sites", name), proxyCheck: raw.proxyCheck ?? {},
    proxy: name => {
      if (name === "direct") return undefined;
      const p = get("proxies", name);
      for (const v of [p.server, p.username, p.password]) if (v) secrets.add(v);
      return p;
    },
  };
}
