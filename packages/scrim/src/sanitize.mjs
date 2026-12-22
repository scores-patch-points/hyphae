import { nerOn, nerSpans } from "./ner.mjs"; import { need, piiSpec } from "./need.mjs"; import { allowTerms, SOFT_CLASSES } from "./config.mjs"; import { isPlaceholderEmail, isFictionPhone, numberIsTechnical, PLACEHOLDER_NAMES } from "./classify.mjs"; import { decide, summarise, useHandedInJudge } from "./decide.mjs"; import { isCommonWord } from "./names.mjs"; import { levelSpans } from "./level.mjs"; import { encodedSpans, transformSpans, isWordlike, decodesToPii } from "./decode.mjs";
// Classes that are only a SHAPE (a long run of letters and digits). Joining a line's words into one string creates that shape out of ordinary words, so the tight-join pass ignores them.
export const ARTIFICIAL_WHEN_JOINED = new Set(["b64token", "b64pii", "entropy", "hextoken", "opaque"]);
// A view of the text with invisible characters removed and look-alike letters folded (NFKC: full-width -> ASCII). Detection runs on the view too; hits map back to the SOURCE text.
export function foldView(t) {
  let text = "", map = [], i = 0;
  for (const ch of t) { const s = i; i += ch.length; if (/[\u00ad\u034f\u061c\u115f\u1160\u17b4\u17b5\u180b-\u180e\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufe00-\ufe0f\ufeff]/.test(ch)) continue; for (const c of ch.normalize("NFKC")) { text += c; for (let k = 0; k < c.length; k++) map.push([s, i]); } }
  return { text, map };
}
export async function sanitizePrompt(prompt, vault, level, { ner: useNer = true, wrap = null } = {}) {
  const { detectPII, resolve } = await import(piiSpec());
  const ner = useNer && nerOn() ? await nerSpans(prompt) : [];   // throws if the local model is down: the caller decides (the gateway falls back to the regex layers)
  await useHandedInJudge();
  const scan = (t) => resolve(detectPII(t)).length > 0, allow = allowTerms();
  // EVERY detector is a SOURCE that affirms ("this span is personal"); EVERY false-positive check is a SOURCE that denies, by name. Penelope's test weighs them (decide.mjs); nothing here decides.
  // The denials run on each candidate BEFORE overlaps are resolved, so a denial of a big span never takes a smaller, different detector's span down with it.
  const denial = (s) => { const t = prompt.slice(s.start, s.end);
    if (SOFT_CLASSES.has(s.cls) && (allow.has(t.trim().toLowerCase()) || (s.cls === "name" && t.split(/[^\p{L}\p{N}'’-]+/u).filter(Boolean).every((w) => allow.has(w.toLowerCase()))))) return "owner:allow-list";   // an allowed project/agent name is not a person
    if (s.cls === "email" && isPlaceholderEmail(t)) return "classify:placeholder-email";
    if ((s.cls === "phone" || s.cls === "idnum" || s.cls === "num") && isFictionPhone(t)) return "classify:fiction-phone";
    if (s.cls === "name" && PLACEHOLDER_NAMES.has(t.trim().toLowerCase())) return "classify:placeholder-name";
    if (level < 2 && (s.cls === "entropy" || s.cls === "hextoken") && (/^(?:[A-Za-z]{2,10}_)?[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$/i.test(t) || /^[0-9a-f]{32}$|^[0-9a-f]{40}$|^[0-9a-f]{64}$/i.test(t)) && !decodesToPii(t, scan)) return "classify:hash-like";   // a UUID or git/sha256 id is an identifier, not personal data (below level 2)
    if ((s.cls === "b64token" || s.cls === "entropy" || s.cls === "hextoken") && isWordlike(t) && !decodesToPii(t, scan)) return "classify:wordlike";
    return null; };
  const learned = vault.learnedNames();
  const tag = (arr, src) => arr.map((s) => (s.src ? s : { ...s, src }));
  const plain = [...tag(detectPII(prompt), "detector:pii"), ...levelSpans(prompt, level, learned)];
  // A rot13/reversal reading is only news where the PLAIN text does not already read that stretch: an email reversed is still an email, so without this every email would be "found" a second time
  // by the transform, mapped back onto itself, and slip past the placeholder denial.
  const overlapsPlain = (x) => plain.some((p) => p.start < x.end && p.end > x.start);
  let C = [...plain, ...encodedSpans(prompt, scan, level), ...transformSpans(prompt, (t) => resolve(detectPII(t))).filter((x) => !overlapsPlain(x)), ...ner];
  if (/[^\x00-\x7f]/.test(prompt)) { const fv = foldView(prompt); if (fv.text !== prompt) C.push(...[...tag(detectPII(fv.text), "detector:pii"), ...levelSpans(fv.text, level, learned), ...encodedSpans(fv.text, (t) => resolve(detectPII(t)).length > 0, level)].filter((s) => fv.map[s.start] && fv.map[s.end - 1]).map((s) => ({ ...s, src: s.src + "@unicode-fold", start: fv.map[s.start][0], end: fv.map[s.end - 1][1] }))); }
  C = C.map((s) => ({ ...s, deny: denial(s) })).sort((a, b) => a.start - b.start || b.end - a.end);
  const decisions = decide(C), sealedCands = decisions.filter((d) => d.action === "seal").map(({ start, end, cls, restore, src }) => ({ start, end, cls, restore, src }));
  const sp = resolve(sealedCands);
  { const merged = []; for (const s of sp) { const l = merged.at(-1); if (l && s.start < l.end) { if (s.end > l.end) l.end = s.end; } else merged.push({ ...s }); } sp.length = 0; sp.push(...merged); }   // overlapping hits are UNIONED: a later, longer hit must extend the seal, never be skipped
  // Learning is Penelope's principle: she holds nothing merely told. A name sealed on ONE reading teaches the exact phrase; its PARTS (a surname alone) are learned from a held verdict (>= 2 sources), the owner, the model, or a span none of whose words is a dictionary word.
  for (const d of decisions) if (d.cls === "name" && d.action === "seal") vault.learnName(prompt.slice(d.start, d.end), isCommonWord, { parts: d.state === "held" || d.affirm.some((x) => /^(owner:|model:)/.test(x)) || (prompt.slice(d.start, d.end).split(/\s+/).length >= 2 && prompt.slice(d.start, d.end).split(/[\s,.]+/).filter(Boolean).every((w) => !isCommonWord(w))) });   // ...or every word of a multi-word span is a non-dictionary word: a dictionary word inside ("Council") is what made false names stick
  let sent = "", i = 0; const pc = {};
  for (const s of sp) { if (s.start < i) continue; const p0 = vault.proxy(s.cls, prompt.slice(s.start, s.end)), p = wrap ? wrap(p0) : p0; sent += prompt.slice(i, s.start) + p; i = s.end; pc[p] = (pc[p] || 0) + 1; }
  return { sent: sent + prompt.slice(i), pc, spans: sp, decisions, decision: summarise(decisions) };
}
