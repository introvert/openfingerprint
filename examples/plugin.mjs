// Add its path to "plugins" in the config file. Every part is optional.
export default {
  // Extra signals for "leaks" and "compare". Each function runs inside the page.
  probes: { pdfViewer: () => navigator.pdfViewerEnabled, gamepads: () => "getGamepads" in navigator },
  // Extra signals for "influence".
  factors: { french: { options: { locale: "fr-FR" } } },
  // Extra detection rules for "score". Return a reason, or nothing.
  rules: { noPdfViewer: { kind: "hint", about: "No built-in PDF viewer", check: s => s.page.pdfViewer === false && "pdfViewerEnabled is false" } },
  // Extra commands. Return data for report.json and sections for the console and HTML report.
  commands: { hello: { help: "An example command.", run: async ctx => ({ data: {}, sections: [{ title: "Hello", notes: [`${ctx.runs} runs`] }] }) } },
  // Label responses your own way. Return nothing to keep the built-in label.
  classify: visit => (visit.title === "Maintenance" ? { outcome: "error", reasons: ["The site is under maintenance."] } : undefined),
  // drivers: { mine: async (spec, options) => ({ version, requests, goto, reload, evaluate, set, init, settle, frames, screenshot, close }) },
};
