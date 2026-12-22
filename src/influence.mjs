import { classify, REFUSED } from "./classify.mjs";
import { separated } from "./evidence.mjs";
import { factors as extra } from "./registry.mjs";
import { observe, shuffle, sleep } from "./observe.mjs";

// Each factor changes one thing a site can learn. "control" changes nothing and measures noise.
const PHONE = "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36";
const BASE = { locale: "en-US", timezoneId: "Europe/London", colorScheme: "light", viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 };
const define = (prop, value) => `Object.defineProperty(Navigator.prototype, ${JSON.stringify(prop)}, { get: () => ${JSON.stringify(value)}, configurable: true });`;
export const FACTORS = {
  control: {},
  language: { options: { locale: "de-DE" } },
  timezone: { options: { timezoneId: "America/New_York" } },
  userAgent: { options: { userAgent: PHONE } },
  screen: { options: { viewport: { width: 390, height: 844 } } },
  pixelRatio: { options: { deviceScaleFactor: 3 } },
  colorScheme: { options: { colorScheme: "dark" } },
  cpuCores: { script: define("hardwareConcurrency", 2) },
  deviceMemory: { script: define("deviceMemory", 2) },
};
/** "language+timezone" changes both at once. Pages can react only to a combination. */
export function pick(only) {
  const all = { ...FACTORS, ...extra };
  if (!only) return all;
  return Object.fromEntries(["control", ...only].map(name => [name, name.split("+").reduce((sum, part) => {
    if (!all[part]) throw new Error(`Unknown signal "${part}". Use ${Object.keys(all).filter(n => n !== "control").join(", ")}.`);
    return { options: { ...sum.options, ...all[part].options }, script: [sum.script, all[part].script].filter(Boolean).join("\n") };
  }, {})]));
}
class Stopped extends Error {}

export async function influence(spec, url, { runs = 5, delayMs = 5000, only, proxy, waitFor, log = () => {} } = {}) {
  const all = pick(only), names = Object.keys(all);
  const groups = { baseline: [], ...Object.fromEntries(names.map(n => [n, []])) };
  const visit = async (factor, record) => {
    const v = await observe(spec, url, { options: { ...BASE, ...factor.options }, script: factor.script, record, proxy, waitFor });
    const c = classify(v);
    // A refusal is the site's answer. Stop here; the remaining variants are not tried against it.
    if (REFUSED.has(c.outcome)) throw new Stopped(`${c.reasons[0]} Testing stopped.`);
    return { reads: v.reads, facts: new Set([...v.facts, ...v.contacted.map(h => `contacts: ${h}`)]) };
  };
  let reads = {};
  try {
    reads = (await visit({}, true)).reads;
    for (let i = 0; i < runs; i++) {
      // Shuffled order, so a site changing over time is not mistaken for an effect.
      for (const name of shuffle(Object.keys(groups))) {
        if (delayMs) await sleep(delayMs);
        log(`round ${i + 1}/${runs}: ${name}`); groups[name].push((await visit(all[name] ?? {}, false)).facts);
      }
    }
  } catch (e) { if (!(e instanceof Stopped)) throw e; return { url, runs, stopped: e.message, reads, effects: [], noise: 0 }; }
  const effects = names.map(name => ({ name, ...separated(groups.baseline, groups[name]) }));
  const control = effects.find(e => e.name === "control"), noise = control.gone.length + control.added.length;
  return { url, runs, reads, noise, effects: effects.filter(e => e !== control).map(e => ({ ...e, changed: e.gone.length + e.added.length > 0, trusted: noise === 0 })) };
}
