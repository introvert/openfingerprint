// Labels one website response. Pure functions: no browser needed to test them.
import { classifiers } from "./registry.mjs";
const VENDORS = [
  ["Cloudflare", /challenges\.cloudflare\.com|cdn-cgi\/challenge-platform/], ["hCaptcha", /hcaptcha\.com/],
  ["reCAPTCHA", /google\.com\/recaptcha|recaptcha\.net/], ["DataDome", /captcha-delivery\.com/],
  ["Arkose", /arkoselabs\.com|funcaptcha\.com/], ["HUMAN", /px-captcha|px-cloud\.net|perimeterx/], ["AWS WAF", /awswaf\.com/],
];
const WORDS = /just a moment|are you (a )?(human|robot)|verify (that )?you are|unusual traffic|checking your browser|complete the (security check|captcha)|press (&|and) hold/i;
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
  if (v.status >= 400 || !v.status) return say("error", `The site answered ${v.status || "nothing"}.`);
  if (!v.text.trim()) return say("empty", "The page has no visible text.");
  const wrong = [...(expect.contains ?? []).filter(s => !v.text.includes(s)).map(s => `Expected text is missing: ${s}`),
    ...(expect.absent ?? []).filter(s => v.text.includes(s)).map(s => `Unwanted text is present: ${s}`)];
  return wrong.length ? say("altered", ...wrong) : say("ok");
}
