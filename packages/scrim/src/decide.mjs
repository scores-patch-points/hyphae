// decide.mjs — PENELOPE DECIDES. scrim's detectors no longer decide anything: each one is a SOURCE that says "this span is personal" (affirm); each classifier, placeholder rule and
// the owner's allow list is a SOURCE that says "it is not" (deny). A reading is testimony: { source, polarity }. The verdict is Penelope's test, ported from penelope/organs/beliefs.mjs
// `judge` (clone @1674202, a PORT: SCRIM_PENELOPE_JUDGE may hand in a module exporting judge(list), which then replaces it, else this port is used and the decision says so):
//   the verdict must SURVIVE REMOVING ANY ONE SOURCE (nobody is the difference that makes the difference).  unheard / waiting (one side, one source) / held|refused (>= 2 agreeing, survives)
//   / contested (both sides). A source counts once, by its latest saying. Independence is only the source's name (a copy under another name is not detected: Penelope's own typed gap).
// FOR WHOM (Penelope's `holdsFor`): a verdict is for someone. The owner's standing is declared below, not buried in a filter: an affirmation from ANY detector stands, because a missed value costs
// more than an alias; a denial stands only from the sources the owner trusts to deny. A contested span with a trusted denial is not sealed; contested with no trusted denial is sealed.
// The low level (readings) is kept whole for the request; only the high level (the landed state) is recorded on the pharos (`scrim.decision`, REC·Figure).
import { pathToFileURL } from "node:url";
export const PORT_NOTE = "judge ported from penelope/organs/beliefs.mjs @1674202 (clone); not Penelope's own code";
const dir = (l) => (!l.length ? null : l.every((t) => t.polarity === l[0].polarity) ? l[0].polarity : "mixed");
export function judgePort(list) {
  const by = new Map(); for (const t of list) by.set(t.source, t);   // each source counts once, by its LATEST saying
  const L = [...by.values()], d = dir(L), without = L.map((t) => ({ dropped: t.source, direction: dir(L.filter((x) => x.source !== t.source)) }));
  const state = d === null ? "unheard" : d === "mixed" ? "contested" : without.every((w) => w.direction === d) ? (d === "affirm" ? "held" : "refused") : "waiting";
  return { state, direction: d, without };
}
let handedIn = null, handedWhy = null;
export async function useHandedInJudge() { const p = process.env.SCRIM_PENELOPE_JUDGE; if (!p) return false; try { const m = await import(pathToFileURL(p).href); if (typeof m.judge !== "function") throw new Error("no judge export"); handedIn = m.judge; return true; } catch (e) { handedWhy = String(e.message).slice(0, 80); return false; } }
export const judge = (list) => (handedIn ? handedIn(list) : judgePort(list));
export const judgeBy = () => (handedIn ? "Penelope (handed in)" : handedWhy ? `port (hand-in failed: ${handedWhy})` : "port");
// THE OWNER'S STANDING (hand-set, a typed gap in the suite's terms): which sources' denials stand. Everything else can only affirm.
export const TRUSTED_DENIERS = [/^owner:/, /^classify:/, /^model:kind$/];
export const standsToDeny = (source) => TRUSTED_DENIERS.some((re) => re.test(source));
/** decide(candidates) -> decisions. A candidate: { start, end, cls, src, deny? } where src is the detector (a source) and deny is the name of a source that refuses it (or null).
 *  Overlapping candidates from DIFFERENT detectors corroborate each other (they are separate sources saying the same thing about the same stretch of text). */
export function decide(cands) {
  const out = [];
  for (const c of cands) {
    const aff = new Set([c.src || "detector:unknown"]);
    for (const o of cands) if (o !== c && !o.deny && o.start < c.end && o.end > c.start && o.src) aff.add(o.src);   // an overlapping nomination by another source is a second saying
    const list = [...aff].map((source) => ({ source, polarity: "affirm" })); if (c.deny) list.push({ source: c.deny, polarity: "deny" });
    const v = judge(list), deniedWithStanding = !!c.deny && standsToDeny(c.deny);
    // THE ACTION FOLLOWS FROM PENELOPE'S STATE, for the owner: refused/unheard never seal; held/waiting seal (one detector is enough: a miss costs more than an alias);
    // contested seals unless a denier the owner trusts is among the deniers.
    const action = v.state === "refused" || v.state === "unheard" ? "keep" : v.state === "contested" ? (deniedWithStanding ? "keep" : "seal") : "seal";
    out.push({ ...c, state: v.state, affirm: [...aff], denied: c.deny || null, action, for: "owner (affirmations from any detector stand; denials only from trusted sources)" });
  }
  return out;
}
/** summarise(decisions) -> a values-free record for the pharos: counts by state, by affirming source set, by refusing source. */
export function summarise(ds) {
  const by_state = {}, by_sources = {}, refused_by = {}; let sealed = 0;
  for (const d of ds) { by_state[d.state] = (by_state[d.state] || 0) + 1; if (d.action === "seal") { sealed++; const k = [...d.affirm].sort().join("+"); by_sources[k] = (by_sources[k] || 0) + 1; } else if (d.denied) refused_by[d.denied] = (refused_by[d.denied] || 0) + 1; }
  return { judge: judgeBy(), sealed, kept: ds.length - sealed, by_state, by_sources: Object.fromEntries(Object.entries(by_sources).sort((a, b) => b[1] - a[1]).slice(0, 8)), refused_by };
}
