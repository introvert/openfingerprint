// One small client for any model that speaks the OpenAI or Anthropic format. No SDK.
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

const FORMATS = {
  openai: {
    path: "/chat/completions", headers: key => (key ? { authorization: `Bearer ${key}` } : {}),
    body: (model, system, user) => ({ model, messages: [{ role: "system", content: system }, { role: "user", content: user }] }),
    read: d => ({ text: d.choices?.[0]?.message?.content, input: d.usage?.prompt_tokens ?? 0, output: d.usage?.completion_tokens ?? 0, cached: d.usage?.prompt_tokens_details?.cached_tokens ?? d.usage?.prompt_cache_hit_tokens ?? 0 }),
  },
  anthropic: {
    path: "/v1/messages", headers: key => ({ "x-api-key": key ?? "", "anthropic-version": "2023-06-01" }),
    body: (model, system, user) => ({ model, max_tokens: 4000, system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }], messages: [{ role: "user", content: user }] }),
    read: d => { const u = d.usage ?? {}, cached = u.cache_read_input_tokens ?? 0; return { text: d.content?.filter(c => c.type === "text").map(c => c.text).join(""), input: (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + cached, output: u.output_tokens ?? 0, cached }; },
  },
};

/**
 * Asks once. An identical question is answered from disk and uses no tokens.
 * Only an answer that parse accepts is stored, so a bad one can be asked again.
 * The fixed instructions come first, so providers with prompt caching can reuse them.
 */
export async function ask(ai, system, user, { cacheDir = ".ofp-cache", parse = t => t } = {}) {
  const format = FORMATS[ai.format ?? "openai"];
  if (!format) throw new Error(`Unknown AI format "${ai.format}". Use openai or anthropic.`);
  const url = ai.baseUrl.replace(/\/$/, "") + format.path, body = JSON.stringify({ ...format.body(ai.model, system, user), ...ai.options });
  const file = join(cacheDir, createHash("sha256").update(url + "\n" + body).digest("hex") + ".json");
  const hit = await readFile(file, "utf8").then(JSON.parse, () => null);
  if (hit) return { value: parse(hit.text), usage: { input: 0, output: 0, cached: 0 }, fromDisk: true };
  const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json", ...format.headers(ai.apiKey) }, body, signal: AbortSignal.timeout(180000) });
  if (!res.ok) throw new Error(`The AI service answered ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const { text, ...usage } = format.read(await res.json());
  if (!text) throw new Error("The AI service returned no text.");
  const value = parse(text);
  await mkdir(cacheDir, { recursive: true }); await writeFile(file, JSON.stringify({ text }), { mode: 0o600 });
  return { value, usage, fromDisk: false };
}
export function readJson(text) {
  try { return JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)); } catch { throw new Error("The AI did not return valid JSON."); }
}
