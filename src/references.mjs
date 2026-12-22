// Saved references: a person's browser ("fingerprint") or a page as a person saw it ("page").
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { basename, dirname } from "node:path";
import { pageFacts } from "./probes.mjs";

export async function save(file, data) { await mkdir(dirname(file), { recursive: true }); await writeFile(file, JSON.stringify(data, null, 2), { mode: 0o600 }); }
async function load(file, kind) {
  const d = JSON.parse(await readFile(file, "utf8"));
  if (d.kind !== kind) throw new Error(`${file} is not a saved ${kind}.`);
  return d;
}
/** An earlier report.json from the same command. */
export async function loadBaseline(file, command) {
  const d = JSON.parse(await readFile(file, "utf8"));
  if (d.command !== command) throw new Error(`${file} is not a report from "${command}".`);
  return d.data;
}
export const loadFingerprint = async file => ({ name: basename(file, ".json"), ...await load(file, "fingerprint") });
export async function loadPages(files, url) {
  const wanted = new URL(url), pages = await Promise.all(files.map(f => load(f, "page")));
  for (const [i, p] of pages.entries()) if (p.address !== wanted.origin + wanted.pathname) throw new Error(`${files[i]} was saved from ${p.address}, not from this page.`);
  return pages.map(p => new Set(p.facts));
}
/** Pasted by a person into their own browser's console. It downloads what the page showed them. */
export const pageSnippet = `(() => { const v = (${pageFacts})(); const d = { kind: "page", address: v.address, savedAt: new Date().toISOString(), facts: v.facts };
  const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(new Blob([JSON.stringify(d)], { type: "application/json" })), download: "page-" + Date.now() + ".json" }); a.click(); return "Saved " + v.facts.length + " facts"; })()`;
