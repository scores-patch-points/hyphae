// Rule 15 / rule 2: a missing input is a refusal that says how to get it, never a silent default or a search of the disk.
export const need = (k) => { const v = process.env[k]; if (!v) { console.error(`scrim: ${k} is not set. ${HOW[k]}`); process.exit(64); } return v; };
const HOW = { SCRIM_PII: "Point it at a module exporting detectPII(text) and resolve(spans) (the sealwall pii.mjs).", SCRIM_LOOK: "Point it at a module exporting lookAtScreen(path, opts) (the screen reader)." };

// The detector module: SCRIM_PII hands one in (it must export detectPII, resolve, deobfuscate); with none, the built-in baseline is used. (A missing HANDED-IN library is a refusal elsewhere; a built-in is not a missing input.)
import { pathToFileURL } from "node:url"; import path from "node:path";
export const piiSpec = () => (process.env.SCRIM_PII ? process.env.SCRIM_PII : pathToFileURL(path.join(path.dirname(new URL(import.meta.url).pathname), "pii-basic.mjs")).href);
export const piiHandedIn = () => !!process.env.SCRIM_PII;
