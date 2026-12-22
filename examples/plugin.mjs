// Add its path to "plugins" in the config file. Every part is optional.
export default {
  // Extra signals for "leaks" and "compare". Each function runs inside the page.
  probes: { pdfViewer: () => navigator.pdfViewerEnabled, gamepads: () => "getGamepads" in navigator },
  // Extra signals for "influence".
  factors: { french: { options: { locale: "fr-FR" } } },
  // Label responses your own way. Return nothing to keep the built-in label.
  classify: visit => (visit.title === "Maintenance" ? { outcome: "error", reasons: ["The site is under maintenance."] } : undefined),
  // drivers: { mine: async (spec, options) => ({ version, requests, goto, reload, evaluate, set, init, settle, frames, screenshot, close }) },
};
