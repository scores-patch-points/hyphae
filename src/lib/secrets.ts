/**
 * gmail·sender secrets — the part never shown.
 *
 * From the operator's Gmail address + the shared site password we quietly
 * derive the Matrix account that IS the connection layer — the account that
 * delivers mail keys to recipients "outside of google":
 *
 *   username  = g<sha256(email) hex, 24 chars>
 *   password  = PBKDF2-HMAC-SHA256("hmail/v2|" + email, sitePassword, 310000, 256 bits), hex
 *
 * The old fast SHA-256 derivation is kept only to migrate existing accounts; new
 * logins use the slow salted derivation and change the homeserver password when a
 * legacy account succeeds. Nothing else is stored: the OAuth token lives in
 * sessionStorage (send-only), and there is no app password or config secret to persist.
 */
import { sha256Hex } from "@/lib/crypto";

/** Deterministic Matrix username for the operator's hyphae account. */
export async function deriveUsername(email: string): Promise<string> {
  const hex = await sha256Hex(email.toLowerCase().trim());
  return "g" + hex.slice(0, 24);
}

const PBKDF2_ITERATIONS = 310_000;

/** Deterministic Matrix password: PBKDF2-HMAC-SHA256 with the email as salt, hex encoded. */
export async function deriveHyphaePassword(
  email: string,
  sitePassword: string,
): Promise<string> {
  const norm = email.trim().toLowerCase();
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(sitePassword),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      hash: "SHA-256",
      salt: new TextEncoder().encode(`hmail/v2|${norm}`),
      iterations: PBKDF2_ITERATIONS,
    },
    key,
    256,
  );
  return Array.from(new Uint8Array(bits))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/** Legacy derivation, kept only so an existing account can sign in and be migrated. */
export async function deriveHyphaePasswordLegacy(
  email: string,
  sitePassword: string,
): Promise<string> {
  return sha256Hex(`hmail/v1\n${email.trim().toLowerCase()}\n${sitePassword}`);
}