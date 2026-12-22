import { startServer } from "../server.mjs";
export default { help: "Host the test page on a public machine, so remote browsers can be fingerprinted (--port 8443).", async run(ctx) {
  const port = Number(ctx.o.port); if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("--port must be from 1 to 65535.");
  await startServer({ host: "0.0.0.0", port });
  console.log(`The test page is open to anyone who can reach port ${port}. It stores nothing.\nSet "collectorUrl": "https://THIS-MACHINE:${port}" in the config file where you run the tests. Do not put a proxy or CDN in front, or the TLS fingerprint will be its own.\nPress Ctrl+C to stop.`);
  return new Promise(() => {});
} };
