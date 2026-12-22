# OpenFingerprint

Find out what a browser leaks, how close it is to a real person's browser, and what websites send back to it. Works with Chromium, Firefox and WebKit, through Playwright, the Chrome DevTools Protocol (CDP) or WebDriver BiDi, directly or through a proxy.

## Install

Needs Node.js 22 or later and `openssl`.

```sh
npm install
npx playwright install chromium firefox webkit
npm run selftest
```

## Commands

| Question | Command |
| --- | --- |
| What does each browser leak? | `leaks --browser chrome,firefox-release` |
| Is this browser like a real user's, or an older version? | `capture`, then `compare --browser chrome` |
| Which detection rules catch bots, and which flag people? | `score --people references/me.json` |
| Which rules are missing? | `suggest --model deepseek --people references/me.json` |
| What does a website send back? | `site --site demo-shop --browser chromium,firefox --proxy direct,example` |
| Which signal, or combination, changes the website? | `influence --site demo-shop --only language,language+timezone` |
| What happens if a setting changes mid-visit? | `run --scenario moving-user` |
| Does my proxy hide my address? | `proxy --proxy example` |

Run each as `node src/cli.mjs <command>`. It prints a summary and writes `report/report.html` and `report/report.json`. Every command accepts `--json`; add `--check` to exit with code 2 when a problem is found.

[USE_CASES.md](USE_CASES.md) shows which commands fit which job. [AGENTS.md](AGENTS.md) explains use by AI agents.

## Choose how the browser is controlled

| Driver | Engines | Best for |
| --- | --- | --- |
| `playwright` | Chromium, Firefox, WebKit | All three engines with one install, and the only WebKit option |
| `cdp` | Chromium | Installed Chrome, Edge or Brave without Playwright's changes |
| `bidi` | Firefox | Released Firefox, through its built-in protocol |

Set `"driver"` for a browser in the config file, or add `--driver cdp` to any command. Prefer `cdp` and `bidi` when results must match released browsers. The driver can change the result: in our tests, one Chrome build had a different TLS fingerprint under Playwright than under CDP.

## Change anything, at any point

| When | How |
| --- | --- |
| For good | Edit `openfingerprint.config.json` |
| For one run | `--set browsers.chrome.headless=false`, repeat as needed |
| While a page is open | A `set` step in a scenario |
| In the tool itself | A plugin with your own drivers, signals or response labels: see [examples/plugin.mjs](examples/plugin.mjs) |
| From your own code | `import { withProfile } from "openfingerprint"` |

A scenario is a list of steps in one open browser. Steps are `goto`, `reload`, `set`, `wait`, `eval` and `screenshot`.

```json
"scenarios": {
  "moving-user": {
    "owned": true,
    "start": { "locale": "en-US", "timezoneId": "Europe/London" },
    "steps": [
      { "goto": "https://staging.example.com/product/1" },
      { "set": { "timezoneId": "America/New_York" } },
      { "reload": true }
    ]
  }
}
```

What `set` can change in an open page:

| Setting | `cdp` | `bidi` | `playwright` |
| --- | --- | --- | --- |
| `timezoneId`, `userAgent` | Yes | Yes | Chromium only |
| `locale`, `deviceScaleFactor` | Yes | Yes | No |
| `viewport` | Yes | Yes | Yes |
| `colorScheme` | Yes | No | Yes |

Proxy, engine and launch flags need a new browser. If a driver cannot make a change, the step fails with the reason instead of being skipped.

## Website responses

| Label | Meaning |
| --- | --- |
| `ok` | The normal page. A CAPTCHA box inside a normal page still counts as `ok`, and its provider is listed. |
| `challenge` | A CAPTCHA or human check replaced the page. |
| `blocked`, `rate_limited` | The site refused with 401, 403, 407 or 451, or with 429. A short refusal message with a normal status also counts as `blocked`. |
| `altered` | The page loaded, but text or numbers differ from the reference. |
| `empty`, `error`, `failed` | No text, a site error, or no response at all. |

A page is `altered` when text, links, images or structured data differ from the reference in every visit, or when `expect` is not met. That does not prove it is fake: A/B tests and signed-out pages also differ.

The reference can be:

- **A browser name.** Each proxy is compared with that browser through the same proxy, so normal regional prices do not count. An automated reference may receive the same fake.
- **Pages a person saved**, the safer choice. Run `capture --page`, follow the steps twice, and list both files.
- **One per proxy:** `"reference": { "germany": ["references/de-1.json", "references/de-2.json"], "default": "chrome" }`.

Use at least 5 runs. In a simulation, a page with 10 A/B-tested parts looked different by chance in 73% of tests with 2 visits, and in 2% with 5.

Refusal messages are recognised in seven European languages. Add others with a plugin's `classify` function.

Set `waitFor` to text that appears last if a page loads slowly.

## Test your own app against your own rules

1. Add the app to `browsers` with its `executablePath`, or `connect` to its debugging address. Give it `"label": "altered"`.
2. Run `score --out report/before` and change the app or the rules.
3. Run `score --out report/after --baseline report/before/report.json`.

The first table shows which signals the new build changed, which rules it no longer triggers and whether its verdict changed. `site --baseline` does the same for website responses.

Rules can be written as data, without code. List the files under `ruleFiles`:

```json
{ "rules": [{ "name": "phoneWithoutTouch", "kind": "contradiction", "about": "A phone without a touch screen",
  "when": [{ "signal": "server.userAgent", "is": "contains", "value": "Android" }, { "signal": "page.touchPoints", "is": "equals", "value": 0 }] }] }
```

## Use any AI model

Only `suggest` uses AI. It works with any service that accepts the OpenAI chat format or the Anthropic format, including DeepSeek, OpenAI, Claude, OpenRouter and local models through Ollama. Add models under `ai.models` in the config file.

Usage stays low because:

- AI is called only when a test browser gets past the current rules, and then once.
- Only signals that differ are sent.
- Kept rules are added to `rules/suggested.json`; earlier ones stay.
- An identical question is answered from `.ofp-cache` without tokens.
- Fixed instructions come first, so provider caching can apply. They are short, and many providers cache only longer prompts.

Every suggested rule is tested in code. It is kept only if it catches a missed browser and flags none of the saved people. Signal values from your saved people that differ are sent to the AI service, so use a local model if that is not acceptable.

`suggest` writes detection rules only. It does not suggest how to get past them.

## Set up browsers, proxies and sites

Edit `openfingerprint.config.json`. Keep secrets in environment variables: `${NAME}` is filled in when used and hidden in reports.

```json
{
  "browsers": {
    "firefox-release": { "driver": "bidi", "engine": "firefox" },
    "chrome": { "driver": "cdp", "engine": "chromium", "channel": "chrome" },
    "my-service": { "driver": "cdp", "engine": "chromium", "connect": "${REMOTE_BROWSER_URL}" }
  },
  "proxies": {
    "germany": { "server": "${PROXY_SERVER}", "username": "${PROXY_USERNAME}", "password": "${PROXY_PASSWORD}" }
  },
  "sites": {
    "my-shop": {
      "url": "https://staging.example.com/product/1",
      "owned": true,
      "reference": "chrome",
      "waitFor": "Price",
      "expect": { "contains": ["Price $99"], "absent": ["Out of stock"] }
    }
  }
}
```

- `channel` or `executablePath` selects an installed browser.
- `connect` uses a remote browser at that address. With the `playwright` driver, add `"protocol": "playwright"` for a Playwright server.
- `context` sets the starting `locale`, `timezoneId`, `userAgent`, `viewport`, `deviceScaleFactor` or `colorScheme`.
- `args` adds launch flags, and `prefs` sets Firefox preferences.
- `label` is `automation` or `altered`. `score` and `site` use it to group results.

## Rules for sites you do not own

Set `owned` only for sites you run or have permission to test. For any other site, OpenFingerprint respects `robots.txt`, waits at least 5 seconds between visits, makes at most 5 rounds, and stops sending a browser and proxy pair once it is refused. `influence` tests at most 3 signals there. It does not solve CAPTCHAs, hide automation or switch identity after a refusal. Check the site's terms first.

## Limits

- Playwright's bundled builds can report leaks that the released browser does not have. Confirm them with `cdp` or `bidi`.
- Playwright's WebKit is not Safari. To record Safari, open the `capture` page in it.
- Headless mode changes some signals. Use `--headed` when comparing with a person's browser.
- The recorded JA4 always describes a fresh connection. Tools that count the session-resumption extension show another value for resumed ones.
- "Stable" does not mean "unique". Uniqueness needs data from many real users.
- `leaks` needs a local browser. For a remote one, run `serve` on a public machine and set `collectorUrl`; then `compare`, `score` and `suggest` work too.
- `score` judges the browser only. It does not see mouse movement, request volume or account history, which real protection should also use.
- Fewer than about 20 saved people cannot show how often a rule flags real visitors.
- DNS leaks, HTTP/3, browser extensions and long-term tracking after clearing data are not tested yet.

See [SPEC.md](SPEC.md) for the design and next steps.
