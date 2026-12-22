# Specification

## Purpose

Answer five questions with evidence that can be repeated:

1. What does this browser reveal?
2. How does it differ from a real person's browser?
3. What does a website send back to it?
4. Which signal causes a different response?
5. Does the proxy hide the real address?

Users: browser and privacy teams, site owners checking their own bot rules, QA teams, and people choosing a browser service.

Not a goal: getting past bot checks. The tool reports refusals. It does not solve, avoid or rank ways around them.

## Approach

| Option | Result |
| --- | --- |
| One script per engine | Rejected. Results would not be comparable. |
| An AI agent as the judge | Rejected. Fingerprints and page text can be compared exactly, at no cost and with the same answer every time. |
| A public fingerprint site | Rejected as the core. Its page can change, and it cannot show whether two of your sites can be linked. |
| Playwright only | Rejected. It covers three engines, but changes some of what is being measured. |
| **A small session interface with replaceable drivers, a local test server and fixed rules** | Chosen. The same tests run over Playwright, CDP or BiDi, and the server also sees headers and TLS. |

An AI model may later propose new probes. A proposal would be kept only if it passes the rules below.

## Layers

```text
Commands      leaks, compare, site, influence, run, proxy
Rules         plain code that turns observations into findings
Session       goto, reload, evaluate, set, init, settle, frames, screenshot
Drivers       playwright | cdp | bidi | plugin
Browser       Chromium, Firefox, WebKit, or a remote service
```

Commands and rules never call a protocol directly. A new protocol needs one file with an `open(spec, options)` function that returns a session. A driver must fail clearly when it cannot make a change, because a skipped change would look like "no effect".

Drivers must also stay close to the browser's defaults. `cdp` adds no feature flags. `bidi` turns off Firefox's `remote.prefs.recommended`, which would otherwise change many defaults.

## Parts

| File | Job |
| --- | --- |
| `config.mjs` | Reads browsers, proxies and sites. Fills in and hides secrets. |
| `browser.mjs`, `drivers/` | Opens a clean session through any driver. |
| `registry.mjs` | Holds drivers, signals and labels, built in or from plugins. |
| `scenario.mjs` | Runs steps in one open browser. |
| `server.mjs`, `tls.mjs` | Serves test and demo pages. Records headers, HTTP/2 settings and JA4. |
| `probes.mjs` | Code that runs inside the browser. |
| `leaks.mjs`, `compare.mjs` | Leak rules and comparison with a capture. |
| `observe.mjs`, `classify.mjs`, `site.mjs` | Visit a page, label the response, run the browser and proxy grid. |
| `influence.mjs` | Changes one signal at a time. |
| `proxy.mjs` | Compares addresses with and without the proxy. |

## Rules

**Clean state.** Every local run uses a new on-disk profile. Every remote run uses a new context.

**Linkability.** An ID must match across two unrelated sites in every profile and differ between profiles. The second half is the control.

**Consistency.** The page must disagree with an iframe, worker or header in every run.

**Exposure.** A detailed value must be identical across all new profiles.

**Site response.** Checks run in this order: challenge, rate limit, block, error, empty, altered, ok. A CAPTCHA provider alone is not a challenge; it must replace the page or come with an error status. "Altered" means that expected text is wrong, a number differs from the reference, or less than 80% of the stable reference content is present. Stable content is what every normal reference visit showed.

**Influence.** Visits are shuffled. A fact counts only if it appears in every run of one group and no run of the other. An unchanged control group runs alongside; if it differs, all results are marked unproven.

**Proxy.** The exit address must differ from the direct address, and WebRTC must not reveal the direct or a local address.

## Trust in the detectors

`selftest` plants leaks and serves demo pages with known behaviour. It checks that planted faults are found and normal behaviour is not reported. CI runs it in Playwright's three engines, released Chrome over CDP and released Firefox over BiDi. A new detector needs one planted fault and one clean case.

This has already caught one error: Playwright turns off Chromium's storage partitioning, which made Chromium appear to leak. The adapter turns it back on, and sets Firefox's own default for the same protection. Reports carry a warning whenever a bundled build was used.

## Next steps

1. Safari through its own WebDriver.
2. A hosted collector, so `leaks` and `compare` work with remote services.
3. DNS leak checks, which need a domain with its own name server.
4. HTTP/3 fingerprints and TLS session linking.
5. Version-to-version regression reports.
