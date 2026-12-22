// config.mjs — user-owned settings in SCRIM_HOME/config.json: {"level":0,"env":{"SCRIM_PII":"…"}}. A real environment variable always wins; nothing is guessed.
import fs from "node:fs"; import path from "node:path";
export const home = () => process.env.SCRIM_HOME || path.join(process.env.HOME, ".scrim");
export const readConfig = () => { try { return JSON.parse(fs.readFileSync(path.join(home(), "config.json"), "utf8")); } catch { return {}; } };
const envFile = () => process.env.SCRIM_CONFIG || path.join(home(), "config.json");   // SCRIM_CONFIG: where the env block comes from (tests); the level always comes from SCRIM_HOME
export function applyConfig() { let e = {}; try { e = JSON.parse(fs.readFileSync(envFile(), "utf8")).env || {}; } catch {} for (const [k, v] of Object.entries(e)) if (process.env[k] == null) process.env[k] = v; }
export function writeConfig(patch) { const c = { ...readConfig(), ...patch }; fs.mkdirSync(home(), { recursive: true }); fs.writeFileSync(path.join(home(), "config.json"), JSON.stringify(c, null, 1)); return c; }

// Allow list: terms that LOOK like names but are not people (your projects, agents, repos). Exact whole-span match, case-insensitive, only for the soft classes below.
// Never applies to ssn/card/keys/emails/numbers. Owner-edited: config.json "allow": [...] and allow.txt (one per line, # comments).
export const SOFT_CLASSES = new Set(["name", "address"]);
export function allowTerms() {
  const s = new Set((readConfig().allow || []).map((x) => String(x).trim().toLowerCase()).filter(Boolean));
  try { for (const l of fs.readFileSync(path.join(home(), "allow.txt"), "utf8").split("\n")) { const t = l.replace(/#.*/, "").trim().toLowerCase(); if (t) s.add(t); } } catch {}
  return s;
}

// KNOWN IDENTIFIERS of the owner, learned from the machine and from config.json "known": [...]: the account username, the hostname and the account's real name. They are sealed wherever they
// appear, in any form (/Users/<name>, -Users-<name>-..., <name>@host), because a path detector only knows one shape. Derived, not typed in; the owner can add more.
import os from "node:os"; import { spawnSync } from "node:child_process";
let knownMemo = null;
export function knownTerms() {
  if (knownMemo) return knownMemo; const out = new Map(), add = (t, cls) => { t = (t || "").trim(); if (t.length >= 3 && !out.has(t.toLowerCase())) out.set(t.toLowerCase(), { term: t, cls }); };
  try { add(os.userInfo().username, "handle"); } catch {}
  try { add(os.hostname().replace(/\.local$/i, ""), "host"); } catch {}
  try { const r = spawnSync("id", ["-F"], { encoding: "utf8", timeout: 2000 }); if (r.status === 0) add(r.stdout, "name"); } catch {}
  for (const t of readConfig().known || []) add(String(t), "name");
  try { for (const l of fs.readFileSync(path.join(home(), "known.txt"), "utf8").split("\n")) add(l.replace(/#.*/, ""), "name"); } catch {}
  return (knownMemo = [...out.values()]);
}
