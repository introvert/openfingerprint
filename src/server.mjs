import net from "node:net";
import http from "node:http";
import http2 from "node:http2";
import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { helloBody, ja4 } from "./tls.mjs";
import * as probes from "./probes.mjs";

const listen = (s, port = 0, host = "127.0.0.1") => new Promise((ok, no) => { s.once("error", no); s.listen(port, host, () => ok(s.address().port)); });
function certificate() {
  const dir = mkdtempSync(join(tmpdir(), "leak-cert-"));
  try {
    execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2", "-subj", "/CN=localhost", "-addext", "subjectAltName=DNS:localhost,DNS:*.localhost", "-keyout", join(dir, "k"), "-out", join(dir, "c")], { stdio: "ignore" });
    return { key: readFileSync(join(dir, "k")), cert: readFileSync(join(dir, "c")) };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

export async function startServer({ onCapture, host, port } = {}) {
  const hellos = new Map(), sockets = new Set(), referers = new Map();
  let httpsPort, httpPort;
  const handler = (req, res) => {
    const secure = !!req.socket.encrypted, url = new URL(req.url, "http://x");
    const host = req.headers[":authority"] ?? req.headers.host ?? "";
    const send = (body, type = "text/html; charset=utf-8", extra = {}) => { res.writeHead(200, { "content-type": type, "cache-control": "no-store", ...extra }); res.end(body); };
    if (url.pathname === "/collect") return send(probes.collectorPage);
    if (url.pathname === "/inner") return send(probes.innerPage);
    if (url.pathname === "/worker.js") return send(probes.worker, "text/javascript");
    if (url.pathname === "/echo") return send(JSON.stringify({
      userAgent: req.headers["user-agent"], acceptLanguage: req.headers["accept-language"] ?? null,
      headerOrder: Object.keys(req.headers).join(","), httpVersion: req.httpVersion,
      http2Settings: req.stream ? JSON.stringify(req.stream.session.remoteSettings) : null,
      ja4: hellos.get(req.socket.remotePort) ?? null,
    }), "application/json");
    if (url.pathname.startsWith("/visit/")) {
      const tracker = `${secure ? "https" : "http"}://tracker.localhost:${secure ? httpsPort : httpPort}/tracker?run=${url.searchParams.get("run")}`;
      return send(probes.hostPage(tracker));
    }
    if (url.pathname === "/tracker") { referers.set(url.searchParams.get("run"), req.headers.referer ?? ""); return send(probes.trackerPage); }
    if (url.pathname === "/cached-id") return send(randomUUID(), "text/plain", { "cache-control": "public, max-age=3600" });
    if (url.pathname === "/capture") return send(probes.capturePage);
    if (url.pathname === "/save" && req.method === "POST" && onCapture) {
      if (new URL(req.headers.origin ?? "http://none").host !== host) { res.writeHead(403); return res.end(); }
      let body = "";
      req.on("data", d => { body += d; if (body.length > 1e6) req.destroy?.(); });
      return req.on("end", () => { try { onCapture(JSON.parse(body)); send("saved", "text/plain"); } catch { res.writeHead(400); res.end(); } });
    }
    // Demo pages with known behaviour, so each detector can be checked against the truth.
    if (url.pathname === "/challenge") { res.writeHead(403, { "content-type": "text/html" }); return res.end("<title>Just a moment...</title><body>Verify you are human"); }
    if (url.pathname === "/denied") return send("<!doctype html><title>Access denied</title><body><p>You have been blocked.");
    if (url.pathname === "/login") return send(`<!doctype html><title>Sign in</title><body><h1>Sign in to your account</h1><p>${"Read our help pages. ".repeat(40)}</p><iframe src="/frame?hcaptcha.com"></iframe>`);
    if (url.pathname === "/frame") return send("widget");
    if (url.pathname === "/ip") return send(req.headers["x-demo-proxy"] ? "203.0.113.7" : "198.51.100.1", "text/plain");
    if (url.pathname.startsWith("/fake/") || url.pathname === "/combo") {
      const odd = (req.headers["user-agent"] ?? "").includes("DecoyMe"), late = "setTimeout(() => { x.textContent = 'Total $";
      const part = { word: `<p>${odd ? "Out of stock" : "In stock"}</p>`, link: `<a href="/${odd ? "trap" : "buy"}">Buy</a>`, image: `<img alt="" src="/${odd ? "fake" : "real"}.png">`,
        data: `<script type="application/ld+json">{"offers":{"price":${odd ? 149 : 99}}}</script>`, late: `<p id="x"></p><script>${late}${odd ? 149 : 99}' }, 8000)</script>`, none: `<p>${Math.random()} people looking</p>`,
        combo: `<p id="x"></p><script>x.textContent = Intl.DateTimeFormat().resolvedOptions().timeZone === "America/New_York" && navigator.language.startsWith("de") ? "Special" : "Usual"</script>` }[url.pathname.split("/").at(-1)] ?? "";
      return send(`<!doctype html><title>Product</title><body>${"abcdefghijkl".split("").map(c => `<p>Detail ${c}</p>`).join("")}${part}`);
    }
    // Demo shop with known behaviour, so influence mode can be checked against the truth.
    if (url.pathname === "/shop") {
      const german = (req.headers["accept-language"] ?? "").startsWith("de"), ua = req.headers["user-agent"] ?? "", mobile = /Mobile/.test(ua), decoy = ua.includes("DecoyMe");
      return send(`<!doctype html><html lang="${german ? "de" : "en"}"><title>${german ? "Laden" : "Shop"}</title><body><h1>${german ? "Willkommen" : "Welcome"}</h1>
<p>${mobile ? "Get our app" : "Desktop catalogue"}</p><p id="price"></p><p>Visitor ${randomUUID()}</p><script>
const tz = Intl.DateTimeFormat().resolvedOptions().timeZone; document.getElementById("price").textContent = "Price $" + (tz === "America/New_York" ? 129 : ${decoy ? 149 : 99}); navigator.hardwareConcurrency;</script>`);
    }
    res.writeHead(404); res.end(host ? "not found" : "");
  };
  const secure = http2.createSecureServer({ ...certificate(), allowHTTP1: true }, handler);
  secure.on("sessionError", () => {}); secure.on("tlsClientError", () => {});
  // The front reads the ClientHello, then hands the untouched bytes to the TLS server.
  const front = net.createServer(socket => {
    sockets.add(socket); socket.on("close", () => { sockets.delete(socket); hellos.delete(socket.remotePort); }); socket.on("error", () => {});
    let buf = Buffer.alloc(0);
    const onData = chunk => {
      buf = Buffer.concat([buf, chunk]);
      const body = helloBody(buf);
      if (body === null && buf.length < 65536) return;
      socket.off("data", onData); socket.pause();
      if (!body) return socket.destroy();
      try { hellos.set(socket.remotePort, ja4(body)); } catch { /* malformed hello: leave it unrecorded */ }
      socket.unshift(buf); secure.emit("connection", socket);
    };
    socket.on("data", onData);
  });
  const plain = http.createServer(handler);
  plain.on("connection", s => { sockets.add(s); s.on("close", () => sockets.delete(s)); });
  httpsPort = await listen(front, port, host); httpPort = await listen(plain);
  return {
    https: name => `https://${name}.localhost:${httpsPort}`, http: name => `http://${name}.localhost:${httpPort}`, referers,
    close: () => { for (const s of sockets) s.destroy(); front.close(); plain.close(); },
  };
}
