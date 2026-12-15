import type { OAuthTokenSet, PkceSession } from "./types";

const PKCE_CHARSET =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~";

export function base64UrlEncode(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

/**
 * Generates an RFC 7636 compliant high-entropy `code_verifier` (43..128 chars).
 */
export function generateCodeVerifier(length = 64): string {
  const clamped = Math.max(43, Math.min(128, Math.floor(length)));
  const rand = crypto.getRandomValues(new Uint8Array(clamped));
  const chars: string[] = new Array(clamped);
  for (let i = 0; i < clamped; i++) {
    chars[i] = PKCE_CHARSET[rand[i]! % PKCE_CHARSET.length]!;
  }
  return chars.join("");
}

/**
 * Computes `BASE64URL(SHA256(ASCII(code_verifier)))` per RFC 7636 Section 4.2.
 */
export async function deriveS256CodeChallenge(verifier: string): Promise<string> {
  if (verifier.length < 43 || verifier.length > 128) {
    throw new Error("PKCE code_verifier length must be between 43 and 128 characters");
  }
  const data = new TextEncoder().encode(verifier);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return base64UrlEncode(new Uint8Array(digest));
}

export async function createSpotifyPkceAuthorizeUrl(params: {
  clientId: string;
  redirectUri: string;
  scopes: ReadonlyArray<string>;
  nowMs?: number;
}): Promise<{ authorizeUrl: string; session: PkceSession }> {
  const clientId = params.clientId.trim();
  if (!clientId) {
    throw new Error("Spotify clientId is required");
  }

  const codeVerifier = generateCodeVerifier(64);
  const codeChallenge = await deriveS256CodeChallenge(codeVerifier);
  const stateBytes = crypto.getRandomValues(new Uint8Array(16));
  const state = base64UrlEncode(stateBytes);

  const url = new URL("https://accounts.spotify.com/authorize");
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("redirect_uri", params.redirectUri);
  url.searchParams.set("code_challenge_method", "S256");
  url.searchParams.set("code_challenge", codeChallenge);
  url.searchParams.set("state", state);
  url.searchParams.set("scope", params.scopes.join(" "));

  return {
    authorizeUrl: url.toString(),
    session: {
      clientId,
      redirectUri: params.redirectUri,
      state,
      codeVerifier,
      codeChallenge,
      createdAtMs: params.nowMs ?? Date.now(),
    },
  };
}

/**
 * Validates OAuth callback `state` against CSRF tampering and exchanges authorization
 * `code` + `code_verifier` against Spotify's token endpoint.
 */
export async function exchangePkceCodeForTokens(params: {
  callbackCode: string;
  callbackState: string;
  expectedSession: PkceSession;
  transport?: (req: Request) => Promise<Response>;
  nowMs?: number;
}): Promise<OAuthTokenSet> {
  if (!params.callbackState || params.callbackState !== params.expectedSession.state) {
    throw new Error("OAuth CSRF state mismatch: aborting token exchange");
  }
  if (!params.callbackCode.trim()) {
    throw new Error("Missing authorization code in callback");
  }

  const body = new URLSearchParams({
    grant_type: "authorization_code",
    client_id: params.expectedSession.clientId,
    code: params.callbackCode.trim(),
    redirect_uri: params.expectedSession.redirectUri,
    code_verifier: params.expectedSession.codeVerifier,
  });

  const fetcher = params.transport ?? ((r: Request) => fetch(r));
  const res = await fetcher(
    new Request("https://accounts.spotify.com/api/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString(),
    })
  );

  if (!res.ok) {
    throw new Error(`Spotify token exchange failed with HTTP ${res.status}`);
  }

  const data = (await res.json()) as {
    access_token: string;
    refresh_token?: string;
    expires_in: number;
    scope?: string;
  };

  const now = params.nowMs ?? Date.now();
  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token ?? null,
    expiresAtMs: now + Math.max(60, data.expires_in - 30) * 1000,
    scope: data.scope ?? "",
  };
}
