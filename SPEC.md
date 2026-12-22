# Specification

## Purpose

Answer seven questions with evidence that can be repeated:

1. What does this browser reveal?
2. How does it differ from a real person's browser?
3. What does a website send back to it?
4. Which signal causes a different response?
5. Does the proxy hide the real address?
6. Which detection rules catch automated and altered browsers, and which flag people?
7. What did a new version of a browser, app or site change?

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

AI has one job: `suggest` proposes detection rules as data. Code tests each one, and the AI never decides a result.

## Layers

```text
Commands      one file each; return data and sections
Report        prints any section to the console, JSON or HTML
Rules         plain code that turns observations into findings
Session       goto, reload, evaluate, set, init, settle, frames, screenshot
Drivers       playwright | cdp | bidi | plugin
Browser       Chromium, Firefox, WebKit, or a remote service
```

A new command needs one file and no change to the report. Commands and rules never call a protocol directly. A new protocol needs one file with an `open(spec, options)` function that returns a session. A driver must fail clearly when it cannot make a change, because a skipped change would look like "no effect".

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
| `influence.mjs` | Changes one signal, or a chosen combination, at a time. |
| `evidence.mjs` | The one rule for "these visits differ", used by `site` and `influence`. |
| `rules.mjs` | Detection rules, the scorecard and changes between versions. |
| `ai.mjs`, `suggest.mjs` | The AI client and the test for suggested rules. |
| `commands/` | One file per command. |
| `proxy.mjs` | Compares addresses with and without the proxy. |

## Rules

**Clean state.** Every local run uses a new on-disk profile. Every remote run uses a new context.

**Linkability.** An ID must match across two unrelated sites in every profile and differ between profiles. The second half is the control.

**Consistency.** The page must disagree with an iframe, worker or header in every run.

**Exposure.** A detailed value must be identical across all new profiles.

**Site response.** Checks run in this order: challenge, rate limit, block, error, empty, altered, ok. A CAPTCHA provider alone is not a challenge; it must replace the page or come with an error status. "Altered" means that expected text is wrong, or that a fact (text, link, image or structured data) separates the reference visits from the tested ones.

**Separation.** A difference counts only if a fact appears in every visit of one group and in no visit of the other. Parts that change by themselves therefore do not count.

**Detection.** One contradiction, or two hints, flags a browser. A contradiction means that the browser disagrees with itself. A hint is something that some real people also show, such as functions replaced by a privacy extension. People who fake their browser's name with an extension will be flagged, so answer a flag with a check, not a block.

**Suggested rules.** Rules are data, so they cannot run code. One is kept only if it catches a missed browser and flags no saved person. With 4 or more people, half are kept from the AI.

**Influence.** Visits are shuffled. A fact counts only if it appears in every run of one group and no run of the other. An unchanged control group runs alongside; if it differs, all results are marked unproven.

**Proxy.** The exit address must differ from the direct address, and WebRTC must not reveal the direct or a local address.

## Trust in the detectors

`selftest` plants leaks and serves demo pages with known behaviour. It checks that planted faults are found and normal behaviour is not reported. CI runs it in Playwright's three engines, released Chrome over CDP and released Firefox over BiDi. A new detector needs one planted fault and one clean case.

This has already caught one error: Playwright turns off Chromium's storage partitioning, which made Chromium appear to leak. The adapter turns it back on, and sets Firefox's own default for the same protection. Reports carry a warning whenever a bundled build was used.

## Next steps

1. Safari through its own WebDriver.
2. Behaviour signals, such as typing and pointer movement, for sites you own.
3. DNS leak checks, which need a domain with its own name server.
4. HTTP/3 fingerprints and TLS session linking.
5. A larger, consented set of real people's browsers.
