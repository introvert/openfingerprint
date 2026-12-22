// Everything replaceable lives here. Built-in parts and plugins register the same way.
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
export const drivers = {
  playwright: () => import("./drivers/playwright.mjs"),
  cdp: () => import("./drivers/cdp.mjs"),
  bidi: () => import("./drivers/bidi.mjs"),
};
export const factors = {}, probes = {}, rules = {}, classifiers = [], commands = {};

/** A plugin's default export: { drivers, commands, rules, factors, probes, classify }, each optional. */
export function register(plugin) {
  for (const [name, d] of Object.entries(plugin.drivers ?? {})) drivers[name] = async () => (typeof d === "function" ? { open: d } : d);
  Object.assign(factors, plugin.factors); Object.assign(probes, plugin.probes); Object.assign(rules, plugin.rules); Object.assign(commands, plugin.commands);
  if (plugin.classify) classifiers.push(plugin.classify);
}
export async function loadPlugins(list = [], configFile) {
  for (const file of list) register((await import(pathToFileURL(resolve(dirname(configFile), file)))).default);
}
