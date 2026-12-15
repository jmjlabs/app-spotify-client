import { describe, expect, test } from "bun:test";
import { findActiveLyricIndex, parseLrcLyrics } from "../src/lyrics";
import {
  createSpotifyPkceAuthorizeUrl,
  deriveS256CodeChallenge,
  exchangePkceCodeForTokens,
} from "../src/pkce";
import { DEMO_PLAYLISTS, PlaybackDeckEngine } from "../src/player-engine";

describe("RFC 7636 OAuth 2.0 PKCE S256 Challenge & CSRF Guard", () => {
  test("computes RFC 7636 Appendix B S256 test vector accurately and blocks state tampering", async () => {
    const rfcVerifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
    const challenge = await deriveS256CodeChallenge(rfcVerifier);
    expect(challenge).toBe("E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");

    const { authorizeUrl, session } = await createSpotifyPkceAuthorizeUrl({
      clientId: "cid_123",
      redirectUri: "https://jmjlabs.github.io/app-spotify-client/",
      scopes: ["playlist-read-private", "user-library-read"],
    });

    expect(authorizeUrl).toContain("code_challenge_method=S256");
    expect(authorizeUrl).toContain(`code_challenge=${session.codeChallenge}`);

    await expect(
      exchangePkceCodeForTokens({
        callbackCode: "auth_code_xyz",
        callbackState: "forged_state",
        expectedSession: session,
      })
    ).rejects.toThrow(/CSRF state mismatch/);

    const tokens = await exchangePkceCodeForTokens({
      callbackCode: "auth_code_xyz",
      callbackState: session.state,
      expectedSession: session,
      nowMs: 1000,
      transport: async (req) => {
        const formParams = new URLSearchParams(await req.text());
        expect(formParams.get("code_verifier")).toBe(session.codeVerifier);
        return new Response(
          JSON.stringify({
            access_token: "BQA_live_token",
            refresh_token: "AQA_refresh",
            expires_in: 3600,
            scope: "playlist-read-private",
          }),
          { status: 200 }
        );
      },
    });
    expect(tokens.accessToken).toBe("BQA_live_token");
    expect(tokens.expiresAtMs).toBeGreaterThan(3_500_000);
  });
});

describe("PlaybackDeckEngine Shuffle Anchor, Repeat Modes & LRC Binary Search", () => {
  test("preserves active track across shuffle toggles and handles off/context/track repeat rules", () => {
    const tracks = DEMO_PLAYLISTS[0]!.tracks;
    const deck = new PlaybackDeckEngine(tracks, () => 0.42);

    deck.nextTrack(true);
    expect(deck.getCurrentTrack()?.id).toBe("trk_02");

    deck.toggleShuffle();
    expect(deck.getSnapshot().currentTrack?.id).toBe("trk_02");
    expect(deck.getSnapshot().queueIndex).toBe(0);
    expect(deck.getSnapshot().playOrder).toHaveLength(4);

    deck.toggleShuffle();
    expect(deck.getSnapshot().playOrder).toEqual([0, 1, 2, 3]);
    expect(deck.getSnapshot().queueIndex).toBe(1);

    deck.cycleRepeatMode();
    deck.cycleRepeatMode(); // 'track'
    deck.setPlaying(true);
    const currDur = deck.getCurrentTrack()!.durationMs;
    deck.tick(currDur + 500);
    expect(deck.getCurrentTrack()?.id).toBe("trk_02");
    expect(deck.getSnapshot().progressMs).toBe(500);
  });

  test("parses multi-tag LRC lyrics and binary-searches active timestamp in O(log N)", () => {
    const lrc = "[00:05.00] Intro verse\n[00:12.50][00:30.00] Chorus hook\n[00:20.00] Bridge";
    const lines = parseLrcLyrics(lrc);
    expect(lines.map((l) => l.timeMs)).toEqual([5000, 12500, 20000, 30000]);

    expect(findActiveLyricIndex(lines, 2000)).toBe(-1);
    expect(findActiveLyricIndex(lines, 12500)).toBe(1);
    expect(findActiveLyricIndex(lines, 19999)).toBe(1);
    expect(findActiveLyricIndex(lines, 25000)).toBe(2);
    expect(findActiveLyricIndex(lines, 45000)).toBe(3);
  });
});
