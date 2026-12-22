// Renders sections: { title, notes, columns, rows, brief, more }. Commands never touch HTML.
const esc = v => String(v ?? "none").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const cell = c => (Array.isArray(c) ? c.map(x => `<code>${esc(x)}</code>`).join("<br>") : ["high", "medium"].includes(c) ? `<b class="${c}">${c}</b>` : esc(c));
const table = s => (s.rows?.length ? `<div class="t"><table><tr>${s.columns.map(h => `<th>${esc(h)}</th>`).join("")}</tr>${s.rows.map(r => `<tr>${r.map(c => `<td>${cell(c)}</td>`).join("")}</tr>`).join("")}</table></div>` : "");
export const html = (sections, date) => `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>OpenFingerprint report</title><style>
:root{color-scheme:light dark}body{font:16px/1.5 system-ui;max-width:1100px;margin:auto;padding:24px}table{border-collapse:collapse;width:100%}td,th{text-align:left;vertical-align:top;padding:8px;border-bottom:1px solid #8886}.t{overflow-x:auto}code{font-size:13px;overflow-wrap:anywhere}td{min-width:90px}.high{color:light-dark(#b00020,#ff8a80)}.medium{color:light-dark(#8a5300,#ffc46b)}summary{cursor:pointer;margin:16px 0}</style>
<h1>OpenFingerprint report</h1><p>${esc(date)}</p>${sections.map(s => `<h2>${esc(s.title)}</h2>${(s.notes ?? []).filter(Boolean).map(n => `<p>${esc(n)}</p>`).join("")}${table(s)}${s.more ? `<details><summary>${esc(s.more.title)}</summary>${table(s.more)}</details>` : ""}`).join("")}</html>`;
export function text(sections) {
  const flat = c => (Array.isArray(c) ? c.slice(0, 6).join(" | ") + (c.length > 6 ? ` | and ${c.length - 6} more` : "") : String(c ?? ""));
  return sections.map(s => [`\n${s.title}`, ...(s.notes ?? []).filter(Boolean).map(n => `  ${n}`), ...(s.rows ?? []).map(r => `  - ${r.slice(0, s.brief).map(flat).filter(Boolean).join("; ")}`)].join("\n")).join("\n");
}
