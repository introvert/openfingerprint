// Labels one website response. Pure functions: no browser needed to test them.
import { classifiers } from "./registry.mjs";
const VENDORS = [
  ["Cloudflare", /challenges\.cloudflare\.com|cdn-cgi\/challenge-platform/], ["hCaptcha", /hcaptcha\.com/],
  ["reCAPTCHA", /google\.com\/recaptcha|recaptcha\.net/], ["DataDome", /captcha-delivery\.com/],
  ["Arkose", /arkoselabs\.com|funcaptcha\.com/], ["HUMAN", /px-captcha|px-cloud\.net|perimeterx/], ["AWS WAF", /awswaf\.com/],
];
const any = (...list) => new RegExp(list.join("|"), "i");
// English, German, French, Spanish, Italian, Portuguese and Dutch. Add others with a plugin's classify function.
const WORDS = any("just a moment", "are you (a )?(human|robot)", "verify (that )?you are", "unusual traffic", "checking your browser", "complete the (security check|captcha|puzzle)", "press (&|and) hold", "slide to (complete|verify)", "enable javascript and cookies to continue",
  "dass sie (ein mensch|kein roboter) sind", "que vous (êtes|n.êtes pas) (un )?(humain|robot)", "que (eres|es) (un )?humano|que no eres un robot", "di (essere umano|non essere un robot)", "que (você )?é humano|que não é um robô", "dat u (een mens|geen robot) bent");
const DENIED = any("access (to this (page|site|website) )?(has been |is )?denied", "you have been blocked", "(request|access) (has been |was )?blocked", "don.t have permission to (view|access)", "zugriff verweigert", "accès refusé", "acceso denegado", "accesso negato", "acesso negado", "toegang geweigerd");
export const REFUSED = new Set(["challenge", "blocked", "rate_limited"]);

export function challenge(v) {
  const sources = [...v.hosts, ...v.frames].join("\n"), vendor = VENDORS.find(([, re]) => re.test(sources))?.[0];
  if (v.headers["cf-mitigated"] === "challenge") return { interstitial: true, vendor: "Cloudflare" };
  const words = WORDS.test(`${v.title}\n${v.text.slice(0, 800)}`);
  // Many normal pages carry a CAPTCHA box or an invisible check. It is a challenge only when it stands in for the page.
  const short = v.text.trim().length < 600;
  return { interstitial: (words && (short || v.status >= 400)) || (!!vendor && v.status >= 400), vendor: vendor ?? null };
}

/** outcome: ok, challenge, blocked, rate_limited, error, empty, altered. Differences from a reference are judged in site.mjs. */
export function classify(v, { expect = {} } = {}) {
  const c = challenge(v), say = (outcome, ...reasons) => ({ status: v.status, captcha: c.vendor, outcome, reasons });
  for (const f of classifiers) { const own = f(v); if (own) return { ...say(own.outcome, ...(own.reasons ?? [])) }; }
  if (c.interstitial) return say("challenge", `A ${c.vendor ?? "human-verification"} check replaced the page.`);
  if (v.status === 429) return say("rate_limited", "The site answered 429, too many requests.");
  if ([401, 403, 407, 451].includes(v.status)) return say("blocked", `The site answered ${v.status}.`);
  // Some services refuse with a normal status. Only a short page counts, so an article about blocking does not.
  if (v.status < 400 && v.text.trim().length < 600 && DENIED.test(`${v.title}\n${v.text}`)) return say("blocked", "A short refusal message replaced the page.");
  if (v.status >= 400 || !v.status) return say("error", `The site answered ${v.status || "nothing"}.`);
  if (!v.text.trim()) return say("empty", "The page has no visible text.");
  const wrong = [...(expect.contains ?? []).filter(s => !v.text.includes(s)).map(s => `Expected text is missing: ${s}`),
    ...(expect.absent ?? []).filter(s => v.text.includes(s)).map(s => `Unwanted text is present: ${s}`)];
  return wrong.length ? say("altered", ...wrong) : say("ok");
}
