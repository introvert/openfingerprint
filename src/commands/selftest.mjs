import { selftest } from "../selftest.mjs";
export default { help: "Check the detectors against planted leaks and demo pages.", async run(ctx) {
  let ok = true; for (const { name, spec } of ctx.browsers()) { console.log(`\n${name}`); ok = await selftest(spec) && ok; } return ok ? 0 : 1;
} };
