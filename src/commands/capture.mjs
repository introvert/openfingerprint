import { join, dirname } from "node:path";
import { mkdir, writeFile } from "node:fs/promises";
import { fingerprint } from "../leaks.mjs";
import { pageSnippet, save } from "../references.mjs";
import { startServer } from "../server.mjs";
export default { help: "Save a reference: a person's browser, a page they saw (--page), or a test browser (--from chrome).", async run(ctx) {
  const file = ctx.o.reference;
  if (ctx.o.page) {
    const out = join(dirname(file), "save-page.js"); await mkdir(dirname(file), { recursive: true }); await writeFile(out, pageSnippet);
    console.log(`1. Open the page in the browser you use every day and wait until it is complete.\n2. Open the browser's console and paste the contents of ${out}. It downloads a file.\n3. Reload and do it again, so parts that change by themselves can be ignored.\n4. List both files as "reference" for the site in the config file.\nThe files hold the text of the page you saw. Sign out first, and keep them private.`);
    return 0;
  }
  if (ctx.o.from) {
    const spec = ctx.spec(ctx.o.from), r = await fingerprint(spec, await ctx.server(), ctx.config.collectorUrl);
    await save(file, { kind: "fingerprint", label: spec.label ?? "automation", savedAt: new Date().toISOString(), ...r }); console.log(`Saved ${ctx.o.from} ${r.version} to ${file}.`); return 0;
  }
  let saved; const done = new Promise(r => { saved = r; }), server = await startServer({ onCapture: saved });
  console.log(`Open this address in the browser you use every day, then press Save:\n  ${server.https("site-a")}/capture\nThe browser will warn about the certificate, because the page is served from this computer.`);
  await save(file, { kind: "fingerprint", label: "person", savedAt: new Date().toISOString(), signals: await done });
  console.log(`Saved to ${file}. It identifies that browser, so keep it private.`);
  await new Promise(r => setTimeout(r, 500)); server.close(); return 0;
} };
