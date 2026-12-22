// Reads a TLS ClientHello and computes its JA4 fingerprint.
import { createHash } from "node:crypto";
const grease = v => (v & 0x0f0f) === 0x0a0a && (v >> 8) === (v & 0xff);
const hex = v => v.toString(16).padStart(4, "0");
const h12 = s => (s ? createHash("sha256").update(s).digest("hex").slice(0, 12) : "000000000000");

/** Joins TLS records; returns the ClientHello body, null when more bytes are needed, false when not TLS. */
export function helloBody(buf) {
  if (buf.length && buf[0] !== 22) return false;
  const parts = [];
  let at = 0, have = 0;
  while (at + 5 <= buf.length && buf[at] === 22) {
    const len = buf.readUInt16BE(at + 3);
    if (at + 5 + len > buf.length) return null;
    parts.push(buf.subarray(at + 5, at + 5 + len));
    have += len; at += 5 + len;
    const all = Buffer.concat(parts);
    if (have >= 4 && have >= 4 + all.readUIntBE(1, 3)) return all[0] === 1 ? all.subarray(4) : false;
  }
  return null;
}

export function ja4(b) {
  let p = 34;
  p += 1 + b[p];
  const cl = b.readUInt16BE(p); p += 2;
  const ciphers = [];
  for (let i = 0; i < cl; i += 2) ciphers.push(b.readUInt16BE(p + i));
  p += cl; p += 1 + b[p];
  const end = p + 2 + b.readUInt16BE(p); p += 2;
  const exts = []; let sigs = [], alpn = "00", version = b.readUInt16BE(0);
  while (p + 4 <= end) {
    const type = b.readUInt16BE(p), len = b.readUInt16BE(p + 2), d = b.subarray(p + 4, p + 4 + len);
    p += 4 + len;
    // pre_shared_key (41) appears only when a connection is resumed. Skipping it gives every
    // connection the JA4 of a fresh one, so a reconnect does not look like another browser.
    if (grease(type) || type === 41) continue;
    exts.push(type);
    if (type === 13) for (let i = 2; i < d.length; i += 2) sigs.push(d.readUInt16BE(i));
    if (type === 16 && d.length > 3) { const s = d.subarray(3, 3 + d[2]).toString(); alpn = s[0] + s.at(-1); }
    if (type === 43) { const v = []; for (let i = 1; i + 1 < d.length; i += 2) v.push(d.readUInt16BE(i)); version = Math.max(...v.filter(x => !grease(x))); }
  }
  const cs = ciphers.filter(c => !grease(c));
  sigs = sigs.filter(s => !grease(s));
  const n = x => String(Math.min(x, 99)).padStart(2, "0");
  const ver = { 0x304: "13", 0x303: "12", 0x302: "11", 0x301: "10" }[version] ?? "00";
  const a = `t${ver}${exts.includes(0) ? "d" : "i"}${n(cs.length)}${n(exts.length)}${alpn}`;
  const list = exts.filter(e => e !== 0 && e !== 16).map(hex).sort().join(",");
  return `${a}_${h12(cs.map(hex).sort().join(","))}_${h12(list + (sigs.length ? "_" + sigs.map(hex).join(",") : ""))}`;
}
