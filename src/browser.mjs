import { drivers } from "./registry.mjs";

/** Playwright's bundled builds differ from released browsers, so their findings need a caveat. */
export const buildNote = spec => spec.connect || spec.channel || spec.executablePath || (spec.driver ?? "playwright") !== "playwright" ? null
  : `This is Playwright's own ${spec.engine} build. Confirm findings in the released browser before blaming it.`;

/**
 * Opens a clean browser state, runs fn with the session, then discards it.
 * A session has: version, requests, goto, reload, eval, set, init, settle, frames, screenshot.
 * set() changes settings while the page is open.
 */
export async function withProfile(spec, options, fn) {
  const name = spec.driver ?? "playwright";
  if (!drivers[name]) throw new Error(`Unknown driver "${name}". Available: ${Object.keys(drivers).join(", ")}.`);
  const driver = await drivers[name](), engine = spec.engine ?? driver.engines?.[0];
  if (driver.engines && !driver.engines.includes(engine)) throw new Error(`The ${name} driver cannot run ${engine}. It supports: ${driver.engines.join(", ")}.`);
  const session = await driver.open({ ...spec, engine }, options);
  // Values cross as JSON text, so every protocol returns the same thing.
  session.eval = async (f, ...args) => JSON.parse(await session.evaluate(`Promise.resolve((${f})(${args.map(a => JSON.stringify(a) ?? "undefined").join(",")})).then(v => JSON.stringify(v ?? null))`));
  try {
    if (spec.initScript) await session.init(spec.initScript);
    return await fn(session);
  } finally { await session.close(); }
}
