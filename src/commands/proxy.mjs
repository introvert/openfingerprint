import { checkProxy } from "../proxy.mjs";
export default { help: "Does the proxy hide the real address, including through WebRTC?", async run(ctx) {
  const data = []; for (const c of ctx.cells().filter(c => c.proxy)) data.push({ browser: c.browser, proxy: c.proxyName, ...await ctx.attempt(() => checkProxy(c.spec, c.proxy, ctx.config.proxyCheck)) });
  if (!data.length) throw new Error("Pass --proxy with a name from the config file.");
  return { data, problems: data.flatMap(p => (p.error ? [`${p.proxy} was not tested.`] : p.problems)), sections: [{ title: "Proxies", columns: ["Browser", "Proxy", "Exit address", "Problems"], rows: data.map(p => [p.browser, p.proxy, p.exitIp ?? "unknown", p.error ? `Not tested: ${p.error}` : p.problems.length ? p.problems : "None found"]) }] };
} };
