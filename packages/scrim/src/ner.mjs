// ner.mjs — the local model nominates names/addresses; a mechanical check disposes (Elinor's discipline: the model may propose, only the source text can confirm).
// A span is kept ONLY if the string occurs verbatim in the prompt. Loopback Ollama only; if it is configured and unreachable, the caller must fail closed.
import { isStreetAddress, looksLikeName } from "./classify.mjs";
const URL_ = () => process.env.SCRIM_OLLAMA || "http://127.0.0.1:11434", MODEL = () => process.env.SCRIM_NER || "";   // read at call time, not import time
export const nerOn = () => !!MODEL();
// A focused second question per nominated name: person, organization, product, place, project or other. Only "person" stays a name. If the model is unsure or errors, the name stays (protective).
async function kindOf(text, span) {
  const ctx = text.slice(Math.max(0, span.start - 60), span.end + 60);
  try {
    const r = await fetch(URL_() + "/api/generate", { method: "POST", signal: AbortSignal.timeout(30000), body: JSON.stringify({ model: MODEL(), stream: false, keep_alive: "30m", options: { temperature: 0, num_predict: 4 },
      prompt: `Text: "${ctx}"\nIn this text, what kind of thing is "${text.slice(span.start, span.end)}"? Answer with exactly one word from: person, organization, product, place, project, other.` }) });
    if (!r.ok) return "person"; return String((await r.json()).response || "").toLowerCase().match(/person|organization|product|place|project|other/)?.[0] || "person";
  } catch { return "person"; }
}
export async function nerSpans(text) {
  if (!/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(URL_())) throw new Error("scrim: SCRIM_OLLAMA must be loopback");
  const r = await fetch(URL_() + "/api/generate", { method: "POST", signal: AbortSignal.timeout(60000), body: JSON.stringify({ model: MODEL(), stream: false, keep_alive: "30m", format: "json", options: { temperature: 0 },
    prompt: `Extract personal identifiers from the text. Return JSON {"names":[...],"addresses":[...],"orgs":[]}. "names" = people's names (first, last, full, titles with names like "Dr. Smith"); NOT companies, products, programs, places or fictional characters. "addresses" = street addresses only: a street number plus street name (for example "22 Baker Street"). A city, county, state, country, river, building, university, website, file path or code identifier is NOT an address. Do NOT include names of software, projects, repositories, AI assistants or agents, tools, products or companies. Copy each EXACTLY as written; do not invent or normalise. If none, empty arrays.\n\nTEXT:\n${text}` }) });
  if (!r.ok) throw new Error("scrim: local model error " + r.status);
  let j; try { j = JSON.parse((await r.json()).response); } catch { throw new Error("scrim: local model returned unreadable output"); }
  const out = [];
  for (const [k, cls] of [["names", "name"], ["addresses", "address"]]) for (const s of [].concat(j[k] || [])) {
    if (typeof s !== "string" || s.length < 2) continue;
    if (cls === "address" ? !isStreetAddress(s) : !looksLikeName(s)) continue;   // the model nominated; the check disposes
    for (let i = text.indexOf(s); i >= 0; i = text.indexOf(s, i + s.length)) out.push({ start: i, end: i + s.length, cls, restore: true, src: "model:ner" });   // verbatim only
  }
  if (process.env.SCRIM_NER_KIND !== "0") for (let i = out.length - 1; i >= 0; i--) if (out[i].cls === "name" && (await kindOf(text, out[i])) !== "person") out.splice(i, 1);
  return out;
}
