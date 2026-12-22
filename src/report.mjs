const esc = v => String(v ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const list = v => [...new Set(v ?? [])].map(x => `<code>${esc(x)}</code>`).join("<br>");
const table = (head, rows) => `<div class="t"><table><tr>${head.map(h => `<th>${h}</th>`).join("")}</tr>${rows.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join("")}</tr>`).join("")}</table></div>`;
const CHANGES = 12;
const LABEL = { ok: "Normal page", challenge: "Human check", blocked: "Blocked", rate_limited: "Rate limited", altered: "Different page", empty: "Empty page", error: "Site error", failed: "Did not load" };
export function html({ date, leaks = {}, influence = [], sites = [], compare = [], proxies = [], scenarios = [] }) {
  let body = "";
  for (const r of scenarios) {
    body += `<h2>${esc(r.name)} in ${esc(r.browser)} via ${esc(r.proxy)}</h2>`;
    body += r.error ? `<p>Not tested: ${esc(r.error)}</p>` : table(["Step", "Action", "Result", "Disappeared", "Appeared"], r.steps.map(s => [s.step, `${esc(s.action)} ${list([JSON.stringify(s.value)])}`, esc(s.error ?? s.stopped ?? LABEL[s.outcome] ?? s.outcome ?? (s.result !== undefined ? JSON.stringify(s.result) : "Done")), list(s.gone), list(s.added)]));
  }
  for (const s of sites) {
    body += `<h2>How ${esc(s.url)} responds</h2>`;
    if (s.skipped) { body += `<p>Not tested: ${esc(s.skipped)}</p>`; continue; }
    body += (s.reference ? `<p>Reference: ${esc(s.reference)}.</p>` : "") + (s.warning ? `<p><b>${esc(s.warning)}</b></p>` : "")
      + table(["Browser", "Proxy", "Responses", "CAPTCHA service seen", "Why"], s.cells.map(c => [esc(c.browser), esc(c.proxy), Object.entries(c.counts).map(([k, n]) => `${LABEL[k] ?? esc(k)}: ${n}`).join("<br>") + (c.stoppedEarly ? "<br>Stopped after the refusal" : ""), esc(c.captcha ?? "none"), list(c.reasons)]));
  }
  for (const c of compare) {
    body += `<h2>${esc(c.browser)} compared with ${esc(c.reference)}</h2>`;
    if (c.error) { body += `<p>Not tested: ${esc(c.error)}</p>`; continue; }
    body += `<p>${c.same} of ${c.total} signals are the same.</p>` + table(["Signal", "Result", "Reference", "Tested browser"], c.rows.filter(r => r.state !== "same").map(r => [esc(r.key), r.state, list([r.reference]), list(r.got)]));
  }
  if (proxies.length) body += "<h2>Proxies</h2>" + table(["Browser", "Proxy", "Exit address", "Problems"], proxies.map(p => [esc(p.browser), esc(p.proxy), esc(p.exitIp ?? "unknown"), p.error ? `Not tested: ${esc(p.error)}` : list(p.problems) || "None found"]));
  for (const [name, r] of Object.entries(leaks)) {
    if (r.error) { body += `<h2>${esc(name)}</h2><p>Not tested: ${esc(r.error)}</p>`; continue; }
    body += `<h2>${esc(name)} ${esc(r.version)}</h2><p>${r.findings.length} findings from ${r.runs} fresh profiles.</p>${r.note ? `<p><b>${esc(r.note)}</b></p>` : ""}`
      + table(["Severity", "Check", "Signal", "What happened", "Evidence"], r.findings.map(f => [`<b class="${f.severity}">${f.severity}</b>`, f.check, esc(f.signal), esc(f.detail), list(f.values)]))
      + `<details><summary>All ${r.signals.length} signals</summary>${table(["Signal", "Across profiles", "Value"], r.signals.map(s => [esc(s.key), s.state, list(s.values ?? [s.value])]))}</details>`;
  }
  for (const r of influence) {
    body += `<h2>Influence on ${esc(r.url)}</h2><p>Browser: ${esc(r.browser)} via ${esc(r.proxy)}. Signals the page read: ${esc(Object.keys(r.reads ?? {}).join(", ") || "none recorded")}.</p>`;
    if (r.error) { body += `<p>Not tested: ${esc(r.error)}</p>`; continue; }
    if (r.stopped) { body += `<p><b>${esc(r.stopped)}</b></p>`; continue; }
    if (r.noise) body += `<p><b>The unchanged control also differed (${r.noise} facts). Treat the rows below as unproven and use more runs.</b></p>`;
    const cap = a => list(a.slice(0, CHANGES)) + (a.length > CHANGES ? `<br>and ${a.length - CHANGES} more in report.json` : "");
    body += table(["Signal changed", "Did the site change?", "Disappeared", "Appeared"], r.effects.map(e => [esc(e.name), e.changed ? (e.trusted ? "<b>Yes</b>" : "Maybe") : "No change seen", cap(e.gone), cap(e.added)]));
  }
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>OpenFingerprint report</title><style>
:root{color-scheme:light dark}body{font:16px/1.5 system-ui;max-width:1100px;margin:auto;padding:24px}table{border-collapse:collapse;width:100%}td,th{text-align:left;vertical-align:top;padding:8px;border-bottom:1px solid #8886}.t{overflow-x:auto}code{font-size:13px;overflow-wrap:anywhere}td{min-width:90px}.high{color:light-dark(#b00020,#ff8a80)}.medium{color:light-dark(#8a5300,#ffc46b)}summary{cursor:pointer;margin:16px 0}</style>
<h1>OpenFingerprint report</h1><p>${esc(date)}</p>${body}</html>`;
}
