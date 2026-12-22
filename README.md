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
| What does each browser leak? | `node src/cli.mjs leaks --browser chromium,firefox,webkit` |
| Is this browser like a real user's? | `node src/cli.mjs capture`, then `node src/cli.mjs compare --browser chrome,firefox` |
| What does a website send back? | `node src/cli.mjs site --site demo-shop --browser chromium,firefox --proxy direct,example` |
| Which signal changes the website? | `node src/cli.mjs influence --site demo-shop` |
| What happens if a setting changes mid-visit? | `node src/cli.mjs run --scenario moving-user` |
| Does my proxy hide my address? | `node src/cli.mjs proxy --proxy example` |

Each command prints a summary and writes `report/report.html` and `report/report.json`. Add `--screenshots` to `site` to keep a picture of each first response.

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
| `blocked`, `rate_limited` | The site refused with 401, 403, 407 or 451, or with 429. |
| `altered` | The page loaded, but text or numbers differ from the reference. |
| `empty`, `error`, `failed` | No text, a site error, or no response at all. |

`altered` does not prove that a page is fake. Regional prices, A/B tests and logged-out pages also differ. To be certain, list text you know is true under `expect`.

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
      "expect": { "contains": ["Price $99"], "absent": ["Out of stock"] }
    }
  }
}
```

- `channel` or `executablePath` selects an installed browser.
- `connect` uses a remote browser at that address. With the `playwright` driver, add `"protocol": "playwright"` for a Playwright server.
- `context` sets the starting `locale`, `timezoneId`, `userAgent`, `viewport`, `deviceScaleFactor` or `colorScheme`.
- `args` adds launch flags, and `prefs` sets Firefox preferences.
- `reference` is the browser whose direct visits count as normal. It must receive the normal page at least twice.

## Rules for sites you do not own

Set `owned` only for sites you run or have permission to test. For any other site, OpenFingerprint respects `robots.txt`, waits at least 5 seconds between visits, makes at most 5 rounds, and stops sending a browser and proxy pair once it is refused. It does not solve CAPTCHAs, hide automation or switch identity after a refusal. Check the site's terms first.

## Limits

- Playwright's bundled builds can report leaks that the released browser does not have. Confirm them with `cdp` or `bidi`.
- Playwright's WebKit is not Safari. To record Safari, open the `capture` page in it.
- Headless mode changes some signals. Use `--headed` when comparing with a person's browser.
- The recorded JA4 always describes a fresh connection. Tools that count the session-resumption extension show another value for resumed ones.
- "Stable" does not mean "unique". Uniqueness needs data from many real users.
- `leaks` and `compare` need a local browser, because the test page runs on your computer.
- DNS leaks, HTTP/3, browser extensions and long-term tracking after clearing data are not tested yet.

See [SPEC.md](SPEC.md) for the design and next steps.
