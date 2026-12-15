import type { PlayerSnapshot, PlaylistSummary, RepeatMode, TrackItem } from "./types";

export const DEMO_PLAYLISTS: ReadonlyArray<PlaylistSummary> = [
  {
    id: "pl_focus_systems",
    name: "Systems Deep Focus",
    description: "Algorithmic ambient & minimal pulse sketches for distributed systems work.",
    tracks: [
      {
        id: "trk_01",
        uri: "spotify:track:trk_01",
        title: "Consensus Heartbeat",
        artist: "Raft & The Quorums",
        album: "Append-Only Sessions",
        durationMs: 24_000,
        bpm: 112,
        previewUrl: null,
        lrcLyrics: `[00:00.00] Leader lease acquired on term 42
[00:05.00] Appending log entries across quorum peers
[00:11.00] Commit index advancing monotonically
[00:17.50] State machine applied with zero drift`,
      },
      {
        id: "trk_02",
        uri: "spotify:track:trk_02",
        title: "Write-Ahead Midnight",
        artist: "B-Tree Trio",
        album: "Page Frame 4096",
        durationMs: 22_000,
        bpm: 96,
        previewUrl: null,
        lrcLyrics: `[00:00.00] Checkpointing dirty frames to disk
[00:06.50] Readers hold snapshot isolation steady
[00:13.00] Sequential writes humming through the cache`,
      },
      {
        id: "trk_03",
        uri: "spotify:track:trk_03",
        title: "Backpressure Dub",
        artist: "Token Bucket",
        album: "Ingress Control",
        durationMs: 26_000,
        bpm: 124,
        previewUrl: null,
        lrcLyrics: `[00:00.00] Ring buffer filling near high-water mark
[00:07.00] Pacing upstream producers cleanly
[00:15.00] P99 tail latency flatlines under load`,
      },
      {
        id: "trk_04",
        uri: "spotify:track:trk_04",
        title: "Zero-Copy Horizon",
        artist: "Slice View",
        album: "Kernel Bypass",
        durationMs: 20_000,
        bpm: 108,
        previewUrl: null,
        lrcLyrics: `[00:00.00] Descriptors mapped directly into user space
[00:06.00] No heap allocations on the hot path
[00:13.00] Pure throughput across the PCIe bus`,
      },
    ],
  },
  {
    id: "pl_late_compile",
    name: "Late Night Compile",
    description: "Crisp synth arpeggios for parser & compiler engineering.",
    tracks: [
      {
        id: "trk_05",
        uri: "spotify:track:trk_05",
        title: "Pratt Precedence",
        artist: "Binding Power",
        album: "Recursive Descent",
        durationMs: 21_000,
        bpm: 128,
        previewUrl: null,
        lrcLyrics: `[00:00.00] Nud and Led binding powers aligned
[00:07.00] Climbing operator precedence without backtracking
[00:14.00] Typed AST emitted cleanly`,
      },
      {
        id: "trk_06",
        uri: "spotify:track:trk_06",
        title: "Static Single Assignment",
        artist: "Phi Node",
        album: "Dominator Tree",
        durationMs: 23_000,
        bpm: 118,
        previewUrl: null,
      },
    ],
  },
];

export class PlaybackDeckEngine {
  private tracks: TrackItem[] = [];
  private playOrder: number[] = [];
  private orderCursor = 0;

  private isPlaying = false;
  private progressMs = 0;
  private volume = 0.8;
  private shuffle = false;
  private repeat: RepeatMode = "off";
  private readonly rng: () => number;

  constructor(initialTracks: ReadonlyArray<TrackItem> = [], rng: () => number = Math.random) {
    this.rng = rng;
    this.loadContext(initialTracks, 0);
  }

  public loadContext(tracks: ReadonlyArray<TrackItem>, startTrackIdx = 0): void {
    this.tracks = tracks.map((t) => ({ ...t }));
    if (this.tracks.length === 0) {
      this.playOrder = [];
      this.orderCursor = 0;
      this.progressMs = 0;
      this.isPlaying = false;
      return;
    }

    const clampedStart = Math.max(0, Math.min(this.tracks.length - 1, startTrackIdx));
    if (this.shuffle) {
      this.buildShuffledOrderAnchor(clampedStart);
    } else {
      this.playOrder = this.tracks.map((_, idx) => idx);
      this.orderCursor = clampedStart;
    }
    this.progressMs = 0;
  }

  private buildShuffledOrderAnchor(anchorTrackIdx: number): void {
    const others: number[] = [];
    for (let i = 0; i < this.tracks.length; i++) {
      if (i !== anchorTrackIdx) others.push(i);
    }
    for (let i = others.length - 1; i > 0; i--) {
      const j = Math.floor(this.rng() * (i + 1));
      const tmp = others[i]!;
      others[i] = others[j]!;
      others[j] = tmp;
    }
    this.playOrder = [anchorTrackIdx, ...others];
    this.orderCursor = 0;
  }

  public togglePlay(): boolean {
    if (this.tracks.length === 0) return false;
    this.isPlaying = !this.isPlaying;
    return this.isPlaying;
  }

  public setPlaying(playing: boolean): void {
    this.isPlaying = this.tracks.length > 0 && playing;
  }

  public toggleShuffle(): boolean {
    this.shuffle = !this.shuffle;
    if (this.tracks.length === 0) return this.shuffle;

    const currentActualIdx = this.playOrder[this.orderCursor] ?? 0;
    if (this.shuffle) {
      this.buildShuffledOrderAnchor(currentActualIdx);
    } else {
      this.playOrder = this.tracks.map((_, idx) => idx);
      this.orderCursor = currentActualIdx;
    }
    return this.shuffle;
  }

  public cycleRepeatMode(): RepeatMode {
    this.repeat =
      this.repeat === "off" ? "context" : this.repeat === "context" ? "track" : "off";
    return this.repeat;
  }

  public setVolume(vol: number): number {
    this.volume = Math.max(0, Math.min(1, Number(vol.toFixed(2))));
    return this.volume;
  }

  public seek(positionMs: number): void {
    const curr = this.getCurrentTrack();
    if (!curr) return;
    this.progressMs = Math.max(0, Math.min(curr.durationMs, Math.round(positionMs)));
  }

  public selectTrackById(trackId: string): boolean {
    const idx = this.tracks.findIndex((t) => t.id === trackId);
    if (idx === -1) return false;

    if (this.shuffle) {
      this.buildShuffledOrderAnchor(idx);
    } else {
      this.orderCursor = idx;
    }
    this.progressMs = 0;
    this.isPlaying = true;
    return true;
  }

  public nextTrack(manualSkip = true): TrackItem | null {
    if (this.tracks.length === 0) return null;

    if (!manualSkip && this.repeat === "track") {
      this.progressMs = 0;
      return this.getCurrentTrack();
    }

    if (this.orderCursor < this.playOrder.length - 1) {
      this.orderCursor += 1;
      this.progressMs = 0;
      return this.getCurrentTrack();
    }

    if (this.repeat === "context" || (manualSkip && this.repeat === "track")) {
      this.orderCursor = 0;
      this.progressMs = 0;
      return this.getCurrentTrack();
    }

    this.progressMs = 0;
    this.isPlaying = false;
    return this.getCurrentTrack();
  }

  public prevTrack(): TrackItem | null {
    if (this.tracks.length === 0) return null;

    if (this.progressMs > 3000) {
      this.progressMs = 0;
      return this.getCurrentTrack();
    }

    if (this.orderCursor > 0) {
      this.orderCursor -= 1;
      this.progressMs = 0;
      return this.getCurrentTrack();
    }

    if (this.repeat === "context") {
      this.orderCursor = this.playOrder.length - 1;
    }
    this.progressMs = 0;
    return this.getCurrentTrack();
  }

  public tick(deltaMs: number): void {
    if (!this.isPlaying || deltaMs <= 0) return;
    const curr = this.getCurrentTrack();
    if (!curr) return;

    const nextPos = this.progressMs + deltaMs;
    if (nextPos >= curr.durationMs) {
      const overflow = nextPos - curr.durationMs;
      this.nextTrack(false);
      if (this.isPlaying) {
        const updated = this.getCurrentTrack();
        if (updated) {
          this.progressMs = Math.min(updated.durationMs - 1, overflow);
        }
      }
    } else {
      this.progressMs = nextPos;
    }
  }

  public searchCatalog(query: string, allPlaylists: ReadonlyArray<PlaylistSummary>): TrackItem[] {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const seen = new Set<string>();
    const hits: TrackItem[] = [];

    for (const pl of allPlaylists) {
      for (const t of pl.tracks) {
        if (seen.has(t.id)) continue;
        if (
          t.title.toLowerCase().includes(q) ||
          t.artist.toLowerCase().includes(q) ||
          t.album.toLowerCase().includes(q)
        ) {
          seen.add(t.id);
          hits.push({ ...t });
        }
      }
    }
    return hits;
  }

  public getCurrentTrack(): TrackItem | null {
    const actualIdx = this.playOrder[this.orderCursor];
    if (actualIdx === undefined) return null;
    const t = this.tracks[actualIdx];
    return t ? { ...t } : null;
  }

  public getSnapshot(): PlayerSnapshot {
    const upNext: TrackItem[] = [];
    for (let i = this.orderCursor + 1; i < Math.min(this.playOrder.length, this.orderCursor + 6); i++) {
      const idx = this.playOrder[i]!;
      const t = this.tracks[idx];
      if (t) upNext.push({ ...t });
    }

    return {
      currentTrack: this.getCurrentTrack(),
      queueIndex: this.orderCursor,
      playOrder: [...this.playOrder],
      upNext,
      isPlaying: this.isPlaying,
      progressMs: Math.round(this.progressMs),
      volume: this.volume,
      shuffle: this.shuffle,
      repeat: this.repeat,
    };
  }
}
