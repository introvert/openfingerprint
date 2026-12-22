// Compares a tested browser with a capture taken in a real person's browser.
const flat = s => ({ ...s.page, acceptLanguage: s.server.acceptLanguage, headerOrder: s.server.headerOrder, http2Settings: s.server.http2Settings, ja4: s.server.ja4,
  workerUserAgent: s.worker?.userAgent, workerWebgl: s.worker?.webglRenderer });
// These depend on the moment or the network, so a difference says nothing about the browser.
const SKIP = new Set(["battery", "network", "webrtcAddresses", "storageQuota", "timezoneOffset"]);
export function compare(reference, runs) {
  const ref = flat(reference), all = runs.map(r => flat(r.signals));
  const rows = Object.keys(ref).filter(k => !SKIP.has(k)).map(key => {
    const got = all.map(a => a[key] ?? null), want = ref[key] ?? null;
    return { key, state: got.every(v => v === want) ? "same" : got.every(v => v === got[0]) ? "different" : "changes", reference: want, got: [...new Set(got)] };
  });
  return { version: runs[0].version, runs: runs.length, same: rows.filter(r => r.state === "same").length, total: rows.length, rows };
}
