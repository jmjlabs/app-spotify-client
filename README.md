# app-spotify-client

Spotify Web API OAuth 2.0 PKCE client and gapless playback transport engine built with strict TypeScript and Bun, featuring RFC 7636 `S256` code-challenge derivation, anchor-preserving Fisher-Yates queue shuffling, $O(\log N)$ binary-searched LRC time-synced lyrics, and a built-in Web Audio procedural groove synthesizer for zero-credential playback on GitHub Pages.

Live Demo: `https://jmjlabs.github.io/app-spotify-client/`

---

## System Intention & Functional Specification

The engineering goal of `app-spotify-client` is to implement a serverless-safe OAuth 2.0 PKCE Web API client paired with a deterministic media transport and synchronized-lyrics state machine:

1. **RFC 7636 OAuth 2.0 PKCE (`S256`) Handshake (`src/pkce.ts`):** Generates cryptographic 64-character `code_verifier` secrets, derives `BASE64URL(SHA-256(verifier))` challenges via Web Crypto, enforces strict `state` token CSRF verification on redirect callbacks, and exchanges authorization codes without exposing a `client_secret` in browser bundles.
2. **Anchor-Preserving Shuffle & 3-State Repeat Queue (`src/player-engine.ts`):** Models gapless overflow transitions (`progressMs + dt >= durationMs`), standard `> 3000 ms` previous-track restart ergonomics, 3-state repeat cycling (`off` $	o$ `context` $	o$ `track`), and anchor-preserving Fisher-Yates shuffling that keeps the currently playing song uninterrupted at queue head and restores its exact linear index when shuffle is disabled.
3. **Time-Synced `.lrc` Lyrics Parser & $O(\log N)$ Playhead Lookup (`src/lyrics.ts`):** Parses multi-timestamp LRC chorus tags (`[00:12.50][00:30.00]`), sorts cues chronologically, binary-searches the active line on every animation tick, and supports click-to-seek on any lyric timestamp.
4. **Procedural Web Audio Stem Synthesizer:** Drives BPM-locked triangle-wave harmonic pulses directly from the transport playhead so visitors on static GitHub Pages experience live audio playback, scrubbing, volume control, and synced lyrics immediately before linking a Spotify Client ID.

---

## Architecture & Data Flow

```text
+-----------------------------------+    +-----------------------------------+
|  RFC 7636 OAuth 2.0 PKCE Module   |    |    LRC Synced Lyrics Engine       |
| - 64-char crypto code_verifier    |    | - Multi-tag timestamp parser      |
| - S256 SHA-256 base64url challenge|    | - O(log N) binary playhead search |
| - CSRF state validation           |    +-----------------+-----------------+
+-----------------+-----------------+                      |
                  |                                        |
                  v                                        v
+----------------------------------------------------------------------------+
|                 PlaybackDeckEngine (Transport State Machine)               |
|  - Anchor-preserving Fisher-Yates playOrder permutation                    |
|  - Repeat FSM (off -> context -> track) & gapless overflow carry           |
|  - Cross-playlist catalog search & Up-Next lookahead slice                 |
+-------------------------------------+--------------------------------------+
                                      |
                                      v
+----------------------------------------------------------------------------+
|         Deck UI + Procedural Web Audio BPM Groove Synthesizer              |
+----------------------------------------------------------------------------+
```

---

## Module Responsibilities

| Module | Path | Responsibility |
| :--- | :--- | :--- |
| **Types & Contracts** | `src/types.ts` | `TrackItem`, `PlaylistSummary`, `PkceSession`, `OAuthTokenSet`, `LrcLine`, and `PlayerSnapshot`. |
| **OAuth 2.0 PKCE** | `src/pkce.ts` | RFC 7636 `code_verifier` generator, `S256` SHA-256 `base64url` encoder, authorize URL builder, and CSRF-checked token exchanger. |
| **Synced LRC Lyrics** | `src/lyrics.ts` | Multi-timestamp `.lrc` parser and $O(\log N)$ binary-search active lyric locator. |
| **Playback Deck Core** | `src/player-engine.ts` | Queue permutation management, repeat/prev/next transport rules, gapless tick overflow, and catalog search. |
| **Web Client & Synth** | `src/main.ts`, `public/*` | Editorial audio workstation UI, BPM-synced Web Audio oscillator deck, LRC click-to-seek, and PKCE handshake inspector. |

---

## Design Decisions & Trade-offs

1. **OAuth 2.0 Authorization Code with PKCE (`S256`) vs. Legacy Implicit Grant**
   - *Decision:* Implement RFC 7636 PKCE (`response_type=code` + `code_challenge_method=S256`) rather than `response_type=token`.
   - *Trade-off:* Implicit Grant leaks raw bearer tokens in browser URL history/referrers and has been deprecated across OAuth 2.1 and Spotify's Web API; PKCE operates 100% client-side on static GitHub Pages while preventing authorization-code interception.
2. **Anchor-Pinned `playOrder` Permutation Array vs. Mutating Track Arrays In-Place**
   - *Decision:* Keep `tracks[]` immutable in album/playlist order and maintain an indirection index array `playOrder: number[]` where `playOrder[0] = currentActualIdx` upon enabling shuffle.
   - *Trade-off:* Toggling shuffle ON never cuts off or repeats the currently playing track, and toggling shuffle OFF restores linear album order in $O(N)$ without losing the listener's position.

---

## Time & Space Complexity

| Operation | Time Complexity | Space Complexity | Notes |
| :--- | :---: | :---: | :--- |
| PKCE `S256` Challenge | $O(1)$ | $O(1)$ | Single 64-byte SHA-256 Web Crypto digest. |
| Shuffle Toggle (`N` tracks) | $O(N)$ | $O(N)$ | Fisher-Yates permutation over $N - 1$ remaining indices. |
| Active LRC Lyric Lookup | $O(\log L)$ | $O(1)$ | Binary search over $L$ sorted lyric timestamps per frame. |
| Transport Tick / Skip | $O(1)$ | $O(1)$ | Constant-time cursor increment with gapless millisecond carry. |

---

## Edge Cases Handled

- **OAuth CSRF State Mismatch:** `exchangePkceCodeForTokens` aborts prior to issuing the POST request if the callback `state` query parameter diverges from `session.state`.
- **Gapless Track Boundary Millisecond Carry:** When a 16.6 ms animation tick pushes `progressMs` past `durationMs` by `overflow` ms, the remainder carries seamlessly into the next track's starting offset rather than accumulating timing drift.
- **3-Second "Restart vs. Previous Track" Rule:** Pressing `Prev` when `progressMs > 3000` rewinds the current track to `0:00`, whereas pressing `Prev` within the first 3 seconds steps backward in `playOrder`.

---

## Usage & Verification Commands

```bash
# Install dependencies
bun install

# Typecheck & lint strict TypeScript
make lint

# Run RFC 7636 Appendix B test vector, shuffle anchor, and LRC binary-search tests
make test

# Build production static bundle into ./dist
make build

# Preview audio deck locally
make serve
```

---

## Key Engineering Learnings

- **Verifying Against Official RFC Test Vectors (`RFC 7636 Appendix B`):** Asserting `deriveS256CodeChallenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk") === "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM"` catches subtle padding (`=`) or `+`/`/` vs. `-`/`_` Base64url encoding bugs immediately.
- **Multi-Tag LRC Compression in Real Song Files:** Many `.lrc` files prefix repeated chorus lines with stacked timestamps (`[00:45.00][01:32.00][02:18.00] Chorus`); looping `RegExp.exec` across all leading tags before slicing the lyric text handles compressed LRC files cleanly.

---

## License

MIT License © 2026 Jinto Josan / jmjlabs
