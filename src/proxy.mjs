import { withProfile } from "./browser.mjs";
const isPrivate = ip => /^(10\.|127\.|0\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|::1$|f[cd]|fe80)/i.test(ip);

export function proxyVerdict({ directIp, exitIp, webrtc }) {
  const problems = [], publicIps = webrtc.filter(ip => !isPrivate(ip));
  if (exitIp === directIp) problems.push("The site sees the same address with and without the proxy.");
  if (publicIps.includes(directIp)) problems.push("WebRTC reveals your real public address around the proxy.");
  const other = publicIps.filter(ip => ip !== directIp && ip !== exitIp);
  if (other.length) problems.push(`WebRTC shows a third public address: ${other.join(", ")}.`);
  const local = webrtc.filter(isPrivate);
  if (local.length) problems.push(`WebRTC reveals a local network address: ${local.join(", ")}.`);
  return { directIp, exitIp, webrtc, problems };
}
async function look(spec, proxy, { ipUrl, stun }) {
  return withProfile(spec, proxy ? { proxy } : {}, async context => {
    const page = await context.newPage();
    await page.goto(ipUrl, { timeout: 30000 });
    const ip = (await page.evaluate(() => document.body.innerText)).match(/\d{1,3}(?:\.\d{1,3}){3}|[\da-f]*:[\da-f:]+/i)?.[0];
    if (!ip) throw new Error(`No IP address found at ${ipUrl}.`);
    const webrtc = await page.evaluate(async stun => {
      if (typeof RTCPeerConnection === "undefined") return [];
      const p = new RTCPeerConnection(stun ? { iceServers: [{ urls: stun }] } : {}), found = new Set(); p.createDataChannel("x");
      const done = new Promise(ok => { p.onicecandidate = e => { if (!e.candidate) return ok(); const a = e.candidate.candidate.split(" ")[4]; if (a && !a.endsWith(".local")) found.add(a); }; setTimeout(ok, 5000); });
      await p.setLocalDescription(await p.createOffer()); await done; p.close(); return [...found];
    }, stun);
    return { ip, webrtc };
  });
}
export async function checkProxy(spec, proxy, settings) {
  const direct = await look(spec, undefined, settings), via = await look(spec, proxy, settings);
  return proxyVerdict({ directIp: direct.ip, exitIp: via.ip, webrtc: via.webrtc });
}
