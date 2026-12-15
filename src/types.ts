export type RepeatMode = "off" | "context" | "track";

export interface TrackItem {
  id: string;
  uri: string;
  title: string;
  artist: string;
  album: string;
  durationMs: number;
  bpm: number;
  previewUrl: string | null;
  lrcLyrics?: string;
}

export interface PlaylistSummary {
  id: string;
  name: string;
  description: string;
  tracks: TrackItem[];
}

export interface PkceSession {
  clientId: string;
  redirectUri: string;
  state: string;
  codeVerifier: string;
  codeChallenge: string;
  createdAtMs: number;
}

export interface OAuthTokenSet {
  accessToken: string;
  refreshToken: string | null;
  expiresAtMs: number;
  scope: string;
}

export interface LrcLine {
  timeMs: number;
  text: string;
}

export interface PlayerSnapshot {
  currentTrack: TrackItem | null;
  queueIndex: number;
  playOrder: ReadonlyArray<number>;
  upNext: TrackItem[];
  isPlaying: boolean;
  progressMs: number;
  volume: number; // 0..1
  shuffle: boolean;
  repeat: RepeatMode;
}
