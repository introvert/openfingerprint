// Detection rules, as a site could apply them. Each looks at one browser's signals and returns a reason or nothing.
// "contradiction": the browser disagrees with itself. "hint": unusual, but some real people look like this too.
const bad = v => v === null || v === undefined || v === "" || String(v).startsWith("error:");
const claimed = ua => (/CriOS|FxiOS|EdgiOS/.test(ua) ? "webkit" : /Firefox\//.test(ua) ? "gecko" : /Chrom(e|ium)\//.test(ua) ? "blink" : /AppleWebKit/.test(ua) ? "webkit" : null);
const system = s => (/Android|Linux|X11|CrOS/i.test(s) ? "Linux" : /iPhone|iPad|Mac/i.test(s) ? "Apple" : /Win/i.test(s) ? "Windows" : null);
const rule = (kind, about, check) => ({ kind, about, check });

export const RULES = {
  automationFlag: rule("contradiction", "The browser says it is automated", s => s.page.automationFlag === true && "navigator.webdriver is true"),
  headlessName: rule("contradiction", "The browser names itself headless", s => /Headless/.test(`${s.server.userAgent} ${s.page.userAgent} ${s.page.clientHints}`) && "Headless appears in its name"),
  headerVsScript: rule("contradiction", "The header and JavaScript name different browsers", s => s.server.userAgent !== s.page.userAgent && "User agents differ"),
  languageVsHeader: rule("contradiction", "The header and JavaScript give different languages", s => {
    const h = s.server.acceptLanguage?.split(",")[0].split(";")[0]; return h && s.page.language && h.toLowerCase() !== s.page.language.toLowerCase() && `${h} and ${s.page.language}`; }),
  pageVsWorker: rule("contradiction", "The page and a background worker disagree", s => {
    const k = ["userAgent", "platform", "language", "timezone", "cpuCores", "deviceMemory", "webglRenderer"].find(k => !bad(s.page[k]) && !bad(s.worker?.[k]) && s.page[k] !== s.worker[k]); return k && `${k}: ${s.page[k]} and ${s.worker[k]}`; }),
  engineVsName: rule("contradiction", "The engine does not match the browser's name", s => { const c = claimed(s.server.userAgent ?? ""); return c && s.page.engine && c !== s.page.engine && `Claims ${c}, runs ${s.page.engine}`; }),
  systemVsPlatform: rule("contradiction", "The operating system does not match the platform", s => { const a = system(s.server.userAgent ?? ""), b = system(s.page.platform ?? ""); return a && b && a !== b && `${a} and ${b}`; }),
  versionVsHints: rule("contradiction", "The version does not match the client hints", s => {
    if (bad(s.page.clientHints)) return; const a = /Chrome\/(\d+)/.exec(s.server.userAgent)?.[1], b = JSON.parse(s.page.clientHints).fullVersionList?.find(x => x.brand === "Chromium")?.version.split(".")[0]; return a && b && a !== b && `${a} and ${b}`; }),
  // Only a hint: privacy extensions that real people use replace functions too.
  changedFunctions: rule("hint", "Built-in functions were replaced", s => !bad(s.page.changedFunctions) && s.page.changedFunctions),
  softwareGraphics: rule("hint", "Graphics are drawn without a graphics card", s => /SwiftShader|llvmpipe|softpipe|Basic Render/i.test(s.page.webglRenderer ?? "") && s.page.webglRenderer),
  noLanguages: rule("hint", "No languages are set", s => s.page.languages === "" && "navigator.languages is empty"),
};

/** One contradiction, or two hints, flags a browser. */
export function judge(signals, rules) {
  const hits = Object.entries(rules).flatMap(([name, r]) => { const reason = r.check(signals); return reason ? [{ name, kind: r.kind, reason: String(reason) }] : []; });
  return { hits, flagged: hits.some(h => h.kind === "contradiction") || hits.length > 1 };
}
/** Records: [{ name, label: "person" | "automation" | "altered", signals }]. */
export function scorecard(records, rules) {
  const browsers = records.map(r => ({ name: r.name, label: r.label, ...judge(r.signals, rules) }));
  const count = (label, test) => { const g = browsers.filter(b => b.label === label); return `${g.filter(test).length} of ${g.length}`; };
  const row = test => ({ automation: count("automation", test), altered: count("altered", test), person: count("person", test) });
  return { browsers, rules: Object.entries(rules).map(([name, r]) => ({ name, kind: r.kind, about: r.about, ...row(b => b.hits.some(h => h.name === name)) })), overall: row(b => b.flagged), people: browsers.filter(b => b.label === "person").length };
}

const PARTS = ["page", "iframe", "worker", "server"];
/** { page: { platform } } becomes { "page.platform": … }. */
export const flatten = s => Object.fromEntries(PARTS.flatMap(p => (s[p] && typeof s[p] === "object" ? Object.entries(s[p]).map(([k, v]) => [`${p}.${k}`, v]) : [])));
const TESTS = {
  equals: (a, b) => a === b, not_equals: (a, b) => !bad(a) && a !== b, contains: (a, b) => !bad(a) && String(a).includes(b), not_contains: (a, b) => !bad(a) && !String(a).includes(b),
  differs_from: (a, b, all) => !bad(a) && !bad(all[b]) && a !== all[b], missing: a => bad(a), above: (a, b) => typeof a === "number" && a > b, below: (a, b) => typeof a === "number" && a < b,
};
/** Turns a rule written as data into a working one. Data cannot run code, so rules from an AI or a file are safe to load. */
export function compileRule(raw) {
  if (!/^[a-zA-Z]\w{0,59}$/.test(raw?.name ?? "")) throw new Error("A rule needs a short name made of letters and digits.");
  if (!["contradiction", "hint"].includes(raw.kind)) throw new Error("kind must be contradiction or hint.");
  if (!Array.isArray(raw.when) || !raw.when.length) throw new Error("when must list at least one condition.");
  for (const c of raw.when) {
    if (!PARTS.includes(String(c.signal).split(".")[0])) throw new Error(`Unknown signal "${c.signal}".`);
    if (!Object.hasOwn(TESTS, c.is)) throw new Error(`Unknown test "${c.is}".`);
    if (c.is === "contains" && !c.value) throw new Error("contains needs a value.");
  }
  return rule(raw.kind, String(raw.about ?? ""), s => { const all = flatten(s); return raw.when.every(c => TESTS[c.is](all[c.signal], c.value, all)) && raw.when.map(c => `${c.signal}: ${String(all[c.signal]).slice(0, 80)}`).join(", "); });
}
/** What a new build of a browser or app did to its verdict, rules and signals. */
export function changes(before, now) {
  return now.filter(b => b.signals).flatMap(b => {
    const old = before.find(x => x.name === b.name); if (!old?.signals) return [{ name: b.name, verdict: `New: ${b.flagged ? "flagged" : "not flagged"}`, lost: [], gained: [], signals: [] }];
    const names = x => x.hits.map(h => h.name), a = flatten(old.signals), c = flatten(b.signals), word = x => (x.flagged ? "flagged" : "not flagged");
    const r = { name: b.name, verdict: old.flagged === b.flagged ? `Still ${word(b)}` : `Was ${word(old)}, now ${word(b)}`, lost: names(old).filter(n => !names(b).includes(n)), gained: names(b).filter(n => !names(old).includes(n)),
      signals: Object.keys({ ...a, ...c }).filter(k => !/battery|network|webrtc|storageQuota/.test(k) && JSON.stringify(a[k]) !== JSON.stringify(c[k])).map(k => `${k}: ${String(a[k]).slice(0, 60)} → ${String(c[k]).slice(0, 60)}`) };
    return old.flagged !== b.flagged || r.lost.length || r.gained.length || r.signals.length ? [r] : [];
  });
}
