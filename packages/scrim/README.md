# scrim

A local gate that stands between your screen/prompts and any frontier agent. Everything runs on this machine.
Real values are swapped for **stable proxies** (`EMAIL_1`, `FACE_1`) that the agent can reason over; the swap back happens locally.
Nothing real-world is sent as pixels when a picture or face is on screen: only a linted text reading.

    ./install.sh              # links ~/.local/bin/scrim, builds the face tool (macOS)
    scrim doctor              # what is wired, what is a typed gap
    scrim gate frame.png "…"  # writes exactly what may be sent to ~/.scrim/outbox
    scrim audit               # hash-chain check + outbox/audit.html: what the frontier saw
    scrim front               # dry run: shows the hook it would add to ~/.claude/settings.json (--enable applies it)
    SCRIM_PII=… SCRIM_LOOK=… node test/falsify.mjs   # try to make it leak

## Conservativeness (`scrim serve` shows it live)
Levels 0-3, measured by `test/tradeoff.mjs` (leak = labelled secrets still readable; utility = labelled task words still readable — a proxy, **not** model quality; confirm with an A/B on the real model).
Held-out (5 prompts, 8 secrets): L0 leaks 8/8, L1 6/8, **L2 0/8 at utility 0.94**, L3 0/8 at 0.82. Dev (7 prompts, 10 secrets): L0 7/10, L2 0/10 at 0.80, L3 0.71. Small sets, hand-labelled by the author: indicative only.

## Fold mode (send what changed)
`scrim gate frame.png "…" --fold <session>` never sends pixels: it sends the screen's OCR lines (PII-proxied) as a first full message, then only added/gone lines. Pattern ported from the-fold `frontier/` (surf: hashed spans; fold: stop by difference; write-back: unchanged costs 0). `test/fold.mjs` replays a frame sequence: edit = 2 spans, a move/scroll of the same content = 0 sent, duplicate buttons stay distinct, replaying the deltas rebuilds the screen exactly. Measured bytes saved (synthetic pages, bytes not tokens): 23% on 4-7 line screens over 5 steps, 46% on a 28-line screen over 3 steps. `--fold-reset` starts the session over (use when the model lost context).
Limits: spans are OCR lines (a reflow resends the lines after it); frame lines get no local-model name check (only prompts do); no model has been asked questions from deltas versus full screens yet, so answer quality is unmeasured.

## Disguised personal data (test/decode.mjs)
Tokens are decoded (base64, base64url, base32, hex, spaced hex, binary, percent, \\x/\\u escapes, nested up to 4 layers, gzip/zlib/brotli) and rescanned; a hit becomes an `encoded` proxy. Unreadable blobs (random-looking base64, embedded data: files, encrypted/compressed bytes) become `opaque` and are not sent: what cannot be verified is not sent. rot13 or reversed text that only reveals data after the transform refuses the send.
Hand-set (typed gaps): MIN_TOKEN 8, OPAQUE_MIN 24, OPAQUE_ENTROPY 4.0, hash-like hex (32/40/64) and UUIDs allowed through below level 2. A short encrypted value (<24 chars) or an encryption of a name is not caught.

## Misfires
`scrim allow add|list|seed [--write]` keeps a list of terms that look like names but are your own projects/agents (exact whole-span match, names and addresses only; never numbers, emails, keys, cards, SSNs). `scrim allow seed` derives candidates from project folders and ledger names on the machine. `~/.scrim/hook.log` records each block's kinds and a masked shape (e.g. `num:9999`, `name:Aaaaaa`), never a value, so a misfire can be diagnosed without exposing it.

## The gateway: SEAL, don't reject (`scrim proxy`)
A Claude Code prompt hook can only block a message, never rewrite it, so it cannot seal. The gateway sits between the client and the API instead:
    scrim proxy --port 18810            # then:  ANTHROPIC_BASE_URL=http://127.0.0.1:18810 claude
- OUT: every text (user, assistant history, tool results, tool inputs) is sealed with stable aliases (`§NAME_3§`, `§EMAIL_1§`); the same value always has the same alias, across turns and sessions (the local vault). Over-aliasing is preferred: if the local model is down the regex layers still seal; if sealing itself fails the request is refused with a 502 and nothing is forwarded.
- THE MODEL IS TOLD: a note is appended to the system prompt (after the cached prefix) saying aliasing is active, how to use an alias verbatim, and not to guess what it hides.
- BACK: aliases in streamed text and in tool calls are replaced with the real values mechanically, including an alias split across chunks. A tool call is restored whole at its end. An alias the vault does not know is left as is. Signed thinking blocks are never touched.
- Images and documents are withheld (replaced by a bracketed note). WebFetch/WebSearch calls are NOT restored (a prompt-injected model could otherwise smuggle real values out in a URL). Text that already looks like an alias is sealed as a literal, so echoing it cannot restore a real value.
- VERIFIED END TO END (2026-12-21, real Claude Code `claude -p` through the gateway, your sign-in works through ANTHROPIC_BASE_URL): the API received 0 occurrences of the demo email, username, surname, first name or hostname; a real model-written tool call arrived as `echo contact is §EMAIL_2§`, was restored to the real value, executed locally, and its output shown to the user.
- `test/proxy.mjs` (19 checks) and `test/proxy-falsify.mjs` (35 attacks, fake upstream: unsealed system prompt, object keys, other endpoints, zero-width/full-width/obfuscated/spaced values, split blocks, owner identifiers in every path form, SSE with CRLF and 7-byte chunks, tool calls to the internet, vault races, fail-closed). Sealing a 126 KB history costs ~1.5 s once, 3 ms repeated, ~0.1 s per new turn (cached by block).
GAPS (stated, not hidden): Bash with curl/wget is not covered by the no-restore rule; the local-model name check runs only on user-authored text of 4,000 characters or fewer (big tool results get the regex layers only); thinking blocks and tool definitions are not sealed; only the Anthropic Messages API is covered (no OpenAI-compatible route yet); a Bash command is left unrestored only if it contains one of a short hand-set list of network commands; the default level is the configured level (1), not "alias everything" (level 2 aliases every capitalised word and digit-bearing token, which hurts code).
The prompt hook is superseded by the gateway and is not installed.

## Penelope decides; the cube is the map
Detectors are sources that affirm, classifiers/placeholder rules/the allow list are sources that deny, and Penelope's contract (the verdict must survive removing any one source; unheard / waiting / held / refused / contested) says what stands, for the owner. `src/decide.mjs` ports her `judge` (a real one can be handed in: `SCRIM_PENELOPE_JUDGE`); the landed state is recorded per request as `scrim.decision` (REC·Figure). Every mechanism is mapped to its cell in [docs/CUBE-MAP.md](docs/CUBE-MAP.md) (data: `docs/cube-map.json`, checked against the pharos library's `cells.json` by `test/cube.mjs`; `holon.json` declares the loop). Behaviour is unchanged by the refactor: identical results on 5,620 real prompts and the 600-document labelled corpus.

## On the pharos (the suite's shared log)
`scrim pharos init --lib <pharos lib/pharos.mjs>` pins a pointer (sha256) and `scrim` writes as writer **scrim** (`~/.pharos/default/scrim.phr`; other writers' files are never touched). Kinds are declared as entries: `scrim.read` (SEG·Figure), `scrim.being` (INS·Figure), `scrim.seal` (SIG·Figure), `scrim.measure` (EVA·Pattern).
- NEVER a real value: the door refuses any entry containing a vault value (the gateway checks in its own thread before posting to the writer worker; a weave costs ~100 ms on a 10k-entry log, so it is off the request path). Entries hold text hashes, offsets, alias ids, counts.
- A read that cannot be written does not happen (`gatedRead`, `readWithRecall`): door off or entry refused -> the read is refused/discarded.
- RESUME, NOT REREAD: before reading, fold backwards and recall the latest entry for the same text hash + reader + language + mode; read only what is new; the new entry names what it resumed from (`of`). A new reader version supersedes without erasing. Measured: the 20-language Panini rerun recalled 5,700 texts, read 0, wrote nothing.
- `scrim pharos ask [--macro] [--common] [--det D] [--lang L]` answers from the log (newest entry per key) without re-running anything.
- Limits: bulk reads are written as one entry per run (weave is one entry at a time); the Panini reads use `loadGrammar().rowsOf`, a lower layer that skips the canonical `readDocument` door and its own pharos gate, so scrim writes the log entry itself (asked of the Bateson session: it recommends asking the Panini owner whether that is allowed).

## Names: mechanical, any size, international (eval/)
`src/names.mjs` (no model, no size cap): a gazetteer of given names/surnames (public frequency lists you supply: SCRIM_NAMES_DIR) assembled by position rules, honorifics, "Last, First", plus LEARNED names (everything ever sealed, whole and by distinctive parts; never learned from CamelCase or ALL-CAPS). A name 253 KB into a 295 KB text is sealed with the model off (test/names.mjs). The gazetteer is US-centric: on 8 Latin-script WikiANN languages it reaches recall 54% / precision 74%; on every non-Latin script it reaches 0%.
`eval/` holds the scoreboard (WikiANN held-out test, 176 languages available; 20 scripts used): `wikiann_eval.py`, `lexicon.py` (a name lexicon learned by CONTRAST: person vs place/org/other tokens in the train split), spaCy `xx_ent_wiki_sm`, and Panini's UD reader (proper nouns, Animacy). Macro over the 20 languages Panini holds: Panini proper nouns recall 51%/precision 32% (places 40% and organisations 32% flagged); contrast lexicon 17%/87%; spaCy 33%/45%; agreement (reader AND a second source) 31%/68%; union of everything 60%/41%. NOT wired into the gateway yet. Languages whose Panini grammar is built from non-commercial treebanks (heb, arb, hin, urd, tam, pol, hun, ukr, bul) are a named gap, not worked around. Results are on the pharos as `scrim.measure`.

## What falsifying the gateway found (all fixed, each now a test)
Unsealed system prompt; unsealed object keys; other JSON endpoints (batches, legacy completion) forwarded raw; zero-width and full-width look-alikes, "jane dot doe at gmail dot com", "[at]/[dot]", spaced-out SSN digits all passed; a value split across two adjacent text blocks passed; CRLF SSE would hang; two processes sharing the vault could give one alias to two people (a wrong restore); the note's own example aliases named real entries; server-side tool calls and network shell commands were restored; false-positive filters ran after overlap resolution and could drop a second detector's hit (the owner's username inside a long path); the owner's username appeared unsealed in dash-encoded paths (`-Users-<name>-`), found only by the REAL end-to-end run and fixed by learning the owner's username/hostname/real name from the machine; the launcher left its child server running after a kill (orphaned gateways); and `serve.mjs` had been broken by a comment swallowing code (now `test/syntax.mjs` compiles every file).

## Measured (2026-12-21; labelled and public corpora)
- 78 harmless prompts (places, orgs, tools, projects, public figures, numbers, paths, placeholders): 4 altered with the local model on; every one is a public figure's name.
- Gretel PII-masking-en-v1 (public, synthetic, Apache-2.0; 600 docs, regex layers): SSN 96%, card 100%, phone 99%, IP 100%, id-numbers 88%, date of birth 77%, street addresses 58%. First 60 docs with the local model: person names 78%, addresses 67%, dob 86%, ids 92%. Names rely on the model; handles/usernames are not detected (0 of 5). "email" scores 0 because every email in that corpus is on a reserved example domain, which is deliberately kept.

## Known open failures (falsification, 2026-12-21)
- **Personal names and street addresses are not detected** (`Jane Doe lives at 1600 Pennsylvania Ave` goes through). No NER in the detectors; the sealwall spaCy door was not running.
- Names/addresses are only caught by the level-2 capitalisation heuristic (a format rule, not a reader): a name at the start of a sentence survives until level 3, and a lowercase name is never caught.
- On frames, the spaced and tight OCR joins can give the same value two proxies (EMAIL_1 and EMAIL_2); stable within a join variant only.
- Vision tests (test/vision.mjs) use SYNTHETIC drawn faces and a generated picture only; real faces, other poses and lighting are untested. Face detection needs MediaPipe 0.10.x on macOS 14 (1.5.0 needs macOS 15) plus opencv-python-headless; Apple Vision (src/faces.swift) did not detect the drawn faces at all.
- Smooth-picture criterion (SMOOTH_COLOURS/SMOOTH_SD) was tuned on 3 images; treat as unproven.
- Picture detection is two hand-set detectors; a wholly flat or pale picture is not seen. Face matching tolerance (FACE_TOL) is hand-set.
- Face path is untested on a real/synthetic face. Hook coverage is Claude Code only; other AI tools need a gateway.
- Absence of a found leak is not proof.
