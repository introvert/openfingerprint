#!/usr/bin/env node
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { builtIn } from "./commands/index.mjs";
import { loadConfig, redact } from "./config.mjs";
import { commands as extra } from "./registry.mjs";
import { html, text } from "./report.mjs";
import { startServer } from "./server.mjs";

const OPTIONS = `  --browser chromium,firefox,webkit   names from the config file (default: chromium)
  --driver playwright|cdp|bidi        how to control the browser (default: from the config file)
  --proxy direct,example              names from the config file (default: direct)
  --site demo-shop, --url https://…   the page to test
  --set browsers.chrome.headless=false   change any config value for this run; repeatable
  --only language,language+timezone   influence: limit or combine signals
  --reference references/me.json      capture and compare: the reference file
  --people references/a.json,…        score and suggest: saved fingerprints of real people
  --baseline old/report.json          score and site: show what changed since that report
  --ignore automationFlag             score and suggest: leave rules out
  --model deepseek                    suggest: an AI model from the config file
  --json                              print one JSON object, for scripts and AI agents
  --check                             exit with code 2 when a problem is found
  --scenario moving-user              run: a scenario from the config file
  --runs 5  --delay 5  --headed  --screenshots  --out report  --config openfingerprint.config.json`;
const str = { type: "string" }, flag = { type: "boolean" };

async function main() {
  const { values: o, positionals: [command] } = parseArgs({ allowPositionals: true, options: {
    browser: str, driver: str, proxy: { ...str, default: "direct" }, site: str, url: str, set: { ...str, multiple: true }, only: str, reference: { ...str, default: "references/me.json" }, people: str, scenario: str, from: str, model: str, save: { ...str, default: "rules/suggested.json" }, baseline: str, ignore: str, port: { ...str, default: "8443" },
    runs: { ...str, default: "5" }, delay: { ...str, default: "5" }, out: { ...str, default: "report" }, config: { ...str, default: "openfingerprint.config.json" }, page: flag, json: flag, check: flag, headed: flag, screenshots: flag, help: flag } });
  const config = await loadConfig(o.config, o.set), all = { ...builtIn, ...Object.fromEntries(Object.entries(extra).map(([n, c]) => [n, async () => c])) };
  if (o.help || !all[command]) {
    const lines = await Promise.all(Object.entries(all).map(async ([n, load]) => `  ${n.padEnd(11)}${(await load()).help}`));
    console.log(`openfingerprint <command> [options]\n\n${lines.join("\n")}\n\n${OPTIONS}`); return o.help ? 0 : 1;
  }
  const runs = Number(o.runs), delay = Number(o.delay); let server;
  if (!Number.isInteger(runs) || runs < 2 || runs > 50) throw new Error("--runs must be a whole number from 2 to 50.");
  if (!(delay >= 0)) throw new Error("--delay must be a number of seconds.");
  await mkdir(o.out, { recursive: true });
  const ctx = {
    o, config, runs, delayMs: delay * 1000, log: m => console.error(m),
    server: async () => (server ??= await startServer()),
    spec: n => ({ ...config.browser(n), ...(o.driver ? { driver: o.driver } : {}), ...(o.headed ? { headless: false } : {}) }),
    browsers(fallback = []) {
      if (o.browser || !fallback.length) return (o.browser ?? "chromium").split(",").map(name => ({ name, spec: ctx.spec(name) }));
      // Nothing was named: use every entry that is set up, and say which were left out.
      return fallback.flatMap(name => { try { return [{ name, spec: ctx.spec(name) }]; } catch (e) { ctx.log(`Skipped ${name}. ${e.message}`); return []; } });
    },
    cells: () => ctx.browsers().flatMap(b => o.proxy.split(",").map(p => ({ browser: b.name, spec: b.spec, proxyName: p, proxy: config.proxy(p) }))),
    attempt: async f => { try { return await f(); } catch (e) { return { error: redact(e.message.split("\n")[0]) }; } },
    /** The page to test, with the limits for sites the user does not own. */
    async target() {
      if (!o.site && !o.url) throw new Error("Pass --site or --url.");
      const site = o.site ? config.site(o.site) : { url: o.url }, demo = site.url.startsWith("demo:");
      if (demo) site.url = (await ctx.server()).http("demo") + site.url.slice(5);
      if (!/^https?:$/.test(new URL(site.url).protocol)) throw new Error("The address must start with http:// or https://.");
      if (!site.owned && delay < 5) throw new Error('--delay must be at least 5 seconds for a site not marked "owned" in the config file.');
      if (!site.owned && runs > 5) throw new Error('--runs can be at most 5 for a site not marked "owned" in the config file.');
      return { site, delayMs: demo ? 0 : ctx.delayMs };
    },
  };
  try {
    const result = await (await all[command]()).run(ctx);
    if (typeof result === "number") return result;
    const date = new Date().toISOString();
    await writeFile(join(o.out, "report.json"), JSON.stringify({ command, date, data: result.data }, null, 2)); await writeFile(join(o.out, "report.html"), html(result.sections, date));
    const problems = result.problems ?? [];
    if (o.json) console.log(JSON.stringify({ command, ok: !problems.length, problems, report: join(o.out, "report.json"), sections: result.sections.map(({ more, brief, ...s }) => ({ ...s, notes: s.notes?.filter(Boolean) })) }));
    else console.log(`${text(result.sections)}\n\nReport: ${join(o.out, "report.html")}`);
    return o.check && problems.length ? 2 : 0;
  } finally { server?.close(); }
}
main().then(code => process.exit(code), e => { console.error(redact(e.message)); process.exit(1); });
