# Use cases

OpenFingerprint is a lab. You put known browsers in and measure which ones a site can tell apart, and why. It works best where you know the right answer: your own site, app or browser.

## Who uses it for what

| Who | Question | Commands | Fit |
| --- | --- | --- | --- |
| Site owner | Which bots get the normal page, and which are refused? | `site` with `owned` and labels | Strong |
| Anti-bot team | Does a rule catch bots without flagging people? | `score`, `suggest` | Strong, given enough saved people |
| Browser or privacy team | What leaks, and what changed since the last version? | `leaks`, `capture --from`, `compare` | Strong |
| App team | What did our new build change, and does our site still recognise it? | `score --baseline`, `site --baseline` | Strong |
| QA team | Does our automation behave like a released browser? | `compare` | Strong |
| QA team | Do language, timezone or device settings change the site correctly? | `influence`, `run` | Strong |
| Privacy-minded user | Does my proxy hide my address? | `proxy` | Good |
| Researcher | Which signals does a page read and react to? | `influence` | Good, within the limits for sites you do not own |
| Buyer of a browser service | How close is it to a real browser? | `serve`, then `compare` | Good |
| Anyone | Is another company's site sending me fake data? | `site` with saved pages | Limited: a difference is not proof |

It is not built for solving CAPTCHAs, large-scale scraping or getting past a site's protection.

## App against site, in both directions

One side changes, the other is measured. Repeat.

1. **Record.** Run `score` and `site` with your app, stock browsers and saved people.
2. **Change one side.** A new app build, or a new detection rule.
3. **Measure** with `--baseline`. For an app change, see which signals moved and which rules it no longer triggers. For a rule change, see which browsers and people it now flags.
4. **Respond.** If the app is no longer recognised, write a rule or ask `suggest` for one.
5. **Keep it.** Add `--check` to CI, so a later change cannot undo the result unnoticed.

Do this only with an app you build and a site you own or may test.

## How bypass tools work, and what gives them away

| Approach | What gives it away | Covered by |
| --- | --- | --- |
| Change values with JavaScript | Page and worker disagree; built-in functions are replaced | `pageVsWorker`, `changedFunctions` |
| Claim to be another browser | The engine, system or version does not match the name | `engineVsName`, `systemVsPlatform`, `versionVsHints` |
| Modify the browser itself | Features or TLS differ from the released version | `compare` with a capture of the released version |
| Send requests without a browser | No JavaScript, images or page requests | Your server logs |
| Use residential proxies | Timezone or language does not fit the address | Your server, with a location database |
| Automate a real browser | The automation flag; then behaviour and volume | `automationFlag`; your server for the rest |
| Pay people to solve CAPTCHAs | One solve, then machine-like activity | Your server |

## Improve a site's protection

- **Look for contradictions, not rare values.** Privacy tools, old devices and assistive technology all look unusual.
- **Combine layers:** network, browser, behaviour and account history.
- **Decide on the server.** Anything decided in the page can be changed there.
- **Respond in steps:** allow, slow down, challenge, block.
- **Measure both errors:** bots missed and people blocked. Some privacy extensions make real people look altered, so always give people a way through.
- **Protect valuable actions,** such as sign-in, checkout and bulk access, rather than every page.
