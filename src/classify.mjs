// Turns one website response into an outcome. Pure functions: no browser needed to test them.
import { classifiers } from "./registry.mjs";
const VENDORS = [
  ["Cloudflare", /challenges\.cloudflare\.com|cdn-cgi\/challenge-platform/], ["hCaptcha", /hcaptcha\.com/],
  ["reCAPTCHA", /google\.com\/recaptcha|recaptcha\.net/], ["DataDome", /captcha-delivery\.com/],
  ["Arkose", /arkoselabs\.com|funcaptcha\.com/], ["HUMAN", /px-captcha|px-cloud\.net|perimeterx/], ["AWS WAF", /awswaf\.com/],
];
const WORDS = /just a moment|are you (a )?(human|robot)|verify (that )?you are|unusual traffic|checking your browser|complete the (security check|captcha)|press (&|and) hold/i;

export function challenge(v) {
  const sources = [...v.hosts, ...v.frames].join("\n"), vendor = VENDORS.find(([, re]) => re.test(sources))?.[0];
  if (v.headers["cf-mitigated"] === "challenge") return { interstitial: true, vendor: "Cloudflare" };
  const words = WORDS.test(`${v.title}\n${v.text.slice(0, 800)}`);
  // Many normal pages carry a CAPTCHA box or an invisible check. It is a challenge only when it stands in for the page.
  const short = v.text.trim().length < 600;
  return { interstitial: (words && (short || v.status >= 400)) || (!!vendor && v.status >= 400), vendor: vendor ?? null };
}

const mask = f => f.replace(/\d+(?:[.,]\d+)*/g, "#");
/** Compares a visit with facts that every reference visit showed. */
export function compareFacts(stable, facts) {
  const missing = stable.filter(f => !facts.has(f));
  const extra = [...facts].filter(f => !stable.includes(f));
  const numbers = missing.filter(f => /\d/.test(f)).flatMap(f => { const other = extra.find(e => mask(e) === mask(f)); return other ? [{ reference: f, got: other }] : []; });
  return { similarity: stable.length ? 1 - missing.length / stable.length : 1, missing, numbers };
}

/** outcome: ok, challenge, blocked, rate_limited, error, empty, altered */
export function classify(v, { expect = {}, stable } = {}) {
  const c = challenge(v), result = { status: v.status, captcha: c.vendor, reasons: [] };
  for (const f of classifiers) { const own = f(v); if (own) return { ...result, ...own }; }
  const say = (outcome, ...reasons) => ({ ...result, outcome, reasons });
  if (c.interstitial) return say("challenge", `A ${c.vendor ?? "human-verification"} check replaced the page.`);
  if (v.status === 429) return say("rate_limited", "The site answered 429, too many requests.");
  if ([401, 403, 407, 451].includes(v.status)) return say("blocked", `The site answered ${v.status}.`);
  if (v.status >= 400 || !v.status) return say("error", `The site answered ${v.status || "nothing"}.`);
  if (!v.text.trim()) return say("empty", "The page has no visible text.");
  const reasons = [];
  for (const s of expect.contains ?? []) if (!v.text.includes(s)) reasons.push(`Expected text is missing: ${s}`);
  for (const s of expect.absent ?? []) if (v.text.includes(s)) reasons.push(`Unwanted text is present: ${s}`);
  if (stable) {
    const d = compareFacts(stable, v.facts);
    result.similarity = d.similarity;
    for (const n of d.numbers.slice(0, 5)) reasons.push(`A number differs. Reference "${n.reference}", here "${n.got}".`);
    if (d.similarity < 0.8) reasons.push(`Only ${Math.round(d.similarity * 100)}% of the reference content is here.`);
  }
  return reasons.length ? say("altered", ...reasons) : say("ok");
}
export const REFUSED = new Set(["challenge", "blocked", "rate_limited"]);
