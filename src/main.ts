import { findActiveLyricIndex, parseLrcLyrics } from "./lyrics";
import { createSpotifyPkceAuthorizeUrl } from "./pkce";
import { DEMO_PLAYLISTS, PlaybackDeckEngine } from "./player-engine";
import type { PlaylistSummary, TrackItem } from "./types";

function formatDuration(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

class ProceduralStemSynth {
  private ctx: AudioContext | null = null;
  private lastBeatIndex = -1;

  public triggerBeatIfDue(progressMs: number, bpm: number, volume: number, playing: boolean): void {
    if (!playing || volume <= 0.01 || typeof window === "undefined") {
      this.lastBeatIndex = -1;
      return;
    }

    const beatDurationMs = 60_000 / Math.max(60, bpm);
    const beatIdx = Math.floor(progressMs / beatDurationMs);
    if (beatIdx === this.lastBeatIndex) return;
    this.lastBeatIndex = beatIdx;

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    if (!this.ctx) this.ctx = new AudioCtx();
    if (this.ctx.state === "suspended") void this.ctx.resume();

    const scale = [220, 261.63, 293.66, 329.63, 392.0];
    const freq = scale[beatIdx % scale.length]!;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    osc.type = "triangle";
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(volume * 0.055, now);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.19);

    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.2);
  }
}

function bootstrap(): void {
  const playlists: PlaylistSummary[] = DEMO_PLAYLISTS.map((p) => structuredClone(p));
  let activePlaylistId = playlists[0]!.id;
  let visibleTracks: TrackItem[] = [...playlists[0]!.tracks];

  const deck = new PlaybackDeckEngine(visibleTracks);
  const synth = new ProceduralStemSynth();

  const playlistsNav = document.getElementById("playlists-nav");
  const queueList = document.getElementById("queue-list");
  const searchInput = document.getElementById("search-input") as HTMLInputElement | null;
  const playlistHeadline = document.getElementById("playlist-headline");
  const tracksTbody = document.getElementById("tracks-tbody");
  const lyricsBox = document.getElementById("lyrics-box");
  const pkceDebug = document.getElementById("pkce-debug");

  const clientIdInput = document.getElementById("client-id-input") as HTMLInputElement | null;
  const pkceBtn = document.getElementById("pkce-connect-btn");

  const npTitle = document.getElementById("np-title");
  const npArtist = document.getElementById("np-artist");
  const shuffleBtn = document.getElementById("shuffle-btn");
  const prevBtn = document.getElementById("prev-btn");
  const playBtn = document.getElementById("play-btn");
  const nextBtn = document.getElementById("next-btn");
  const repeatBtn = document.getElementById("repeat-btn");
  const scrubRange = document.getElementById("scrub-range") as HTMLInputElement | null;
  const timeCurr = document.getElementById("time-curr");
  const timeTotal = document.getElementById("time-total");
  const volRange = document.getElementById("vol-range") as HTMLInputElement | null;

  const renderAll = (): void => {
    const snap = deck.getSnapshot();
    const curr = snap.currentTrack;

    if (playlistsNav) {
      playlistsNav.innerHTML = playlists
        .map(
          (pl) =>
            `<button type="button" class="nav-btn ${pl.id === activePlaylistId ? "active" : ""}" data-pl="${pl.id}">${pl.name}</button>`
        )
        .join("");
    }

    if (queueList) {
      queueList.innerHTML =
        snap.upNext.length === 0
          ? `<span class="muted" style="font-family:var(--mono)">End of context</span>`
          : snap.upNext
              .map(
                (t, idx) =>
                  `<div class="queue-item">${idx + 1}. ${t.title} <span class="muted">· ${t.artist}</span></div>`
              )
              .join("");
    }

    if (tracksTbody) {
      tracksTbody.innerHTML = visibleTracks
        .map((t, i) => {
          const isCurr = curr?.id === t.id;
          return `<tr class="track-row ${isCurr ? "playing" : ""}" data-trk="${t.id}">
            <td>${isCurr && snap.isPlaying ? "▶" : i + 1}</td>
            <td>${t.title}</td>
            <td>${t.artist}</td>
            <td>${t.album}</td>
            <td>${t.bpm}</td>
            <td>${formatDuration(t.durationMs)}</td>
          </tr>`;
        })
        .join("");
    }

    if (lyricsBox) {
      if (curr?.lrcLyrics) {
        const lines = parseLrcLyrics(curr.lrcLyrics);
        const activeIdx = findActiveLyricIndex(lines, snap.progressMs);
        lyricsBox.innerHTML = lines
          .map(
            (l, idx) =>
              `<div class="lyric-line ${idx === activeIdx ? "active" : ""}" data-seek-ms="${l.timeMs}" style="cursor:pointer">[${formatDuration(l.timeMs)}] ${l.text}</div>`
          )
          .join("");
      } else {
        lyricsBox.innerHTML = `<span class="muted">Instrumental track — no LRC lyrics attached.</span>`;
      }
    }

    if (npTitle) npTitle.textContent = curr ? curr.title : "No Track";
    if (npArtist) npArtist.textContent = curr ? `${curr.artist} · ${curr.album}` : "--";
    if (playBtn) playBtn.textContent = snap.isPlaying ? "Pause (Space)" : "Play (Space)";

    if (shuffleBtn) {
      shuffleBtn.textContent = `Shuffle: ${snap.shuffle ? "On" : "Off"}`;
      shuffleBtn.classList.toggle("active", snap.shuffle);
    }
    if (repeatBtn) {
      repeatBtn.textContent = `Repeat: ${snap.repeat}`;
      repeatBtn.classList.toggle("active", snap.repeat !== "off");
    }

    if (curr && scrubRange && timeCurr && timeTotal) {
      scrubRange.max = String(curr.durationMs);
      scrubRange.value = String(snap.progressMs);
      timeCurr.textContent = formatDuration(snap.progressMs);
      timeTotal.textContent = formatDuration(curr.durationMs);
    }
  };

  playlistsNav?.addEventListener("click", (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>("[data-pl]");
    if (!btn || !btn.dataset.pl) return;
    const found = playlists.find((p) => p.id === btn.dataset.pl);
    if (!found) return;
    activePlaylistId = found.id;
    visibleTracks = [...found.tracks];
    if (playlistHeadline) playlistHeadline.textContent = `${found.name.toUpperCase()} — ${found.description}`;
    deck.loadContext(visibleTracks, 0);
    renderAll();
  });

  tracksTbody?.addEventListener("click", (e) => {
    const row = (e.target as HTMLElement).closest<HTMLElement>("[data-trk]");
    if (!row || !row.dataset.trk) return;
    if (!deck.selectTrackById(row.dataset.trk)) {
      deck.loadContext(visibleTracks, 0);
      deck.selectTrackById(row.dataset.trk);
    }
    renderAll();
  });

  lyricsBox?.addEventListener("click", (e) => {
    const line = (e.target as HTMLElement).closest<HTMLElement>("[data-seek-ms]");
    if (!line || !line.dataset.seekMs) return;
    deck.seek(Number(line.dataset.seekMs));
    renderAll();
  });

  searchInput?.addEventListener("input", () => {
    const q = searchInput.value.trim();
    if (!q) {
      const pl = playlists.find((p) => p.id === activePlaylistId) ?? playlists[0]!;
      visibleTracks = [...pl.tracks];
      if (playlistHeadline) playlistHeadline.textContent = pl.name.toUpperCase();
    } else {
      visibleTracks = deck.searchCatalog(q, playlists);
      if (playlistHeadline) playlistHeadline.textContent = `SEARCH RESULTS FOR "${q.toUpperCase()}"`;
    }
    renderAll();
  });

  playBtn?.addEventListener("click", () => {
    deck.togglePlay();
    renderAll();
  });
  prevBtn?.addEventListener("click", () => {
    deck.prevTrack();
    renderAll();
  });
  nextBtn?.addEventListener("click", () => {
    deck.nextTrack(true);
    renderAll();
  });
  shuffleBtn?.addEventListener("click", () => {
    deck.toggleShuffle();
    renderAll();
  });
  repeatBtn?.addEventListener("click", () => {
    deck.cycleRepeatMode();
    renderAll();
  });

  scrubRange?.addEventListener("input", () => {
    deck.seek(Number(scrubRange.value));
    renderAll();
  });

  volRange?.addEventListener("input", () => {
    deck.setVolume(Number(volRange.value) / 100);
  });

  pkceBtn?.addEventListener("click", async () => {
    const cid = clientIdInput?.value.trim() || "demo_jmjlabs_spotify_client_id";
    const redirectUri = window.location.origin + window.location.pathname;
    const { authorizeUrl, session } = await createSpotifyPkceAuthorizeUrl({
      clientId: cid,
      redirectUri,
      scopes: ["user-read-playback-state", "user-modify-playback-state", "playlist-read-private"],
    });

    sessionStorage.setItem("jmjlabs.spotify.pkce", JSON.stringify(session));
    if (pkceDebug) {
      pkceDebug.style.display = "block";
      pkceDebug.innerHTML = `<strong>RFC 7636 OAuth 2.0 PKCE S256 Handshake Prepared:</strong><br/>
        • verifier (${session.codeVerifier.length} chars): <code>${session.codeVerifier.slice(0, 28)}...</code><br/>
        • S256 challenge: <code>${session.codeChallenge}</code><br/>
        • CSRF state: <code>${session.state}</code><br/>
        • Authorize Endpoint: <a href="${authorizeUrl}" target="_blank" rel="noopener">Open Spotify OAuth Consent &nearr;</a>`;
    }
  });

  window.addEventListener("keydown", (e) => {
    if (document.activeElement?.tagName === "INPUT") return;
    if (e.code === "Space") {
      e.preventDefault();
      deck.togglePlay();
      renderAll();
    }
  });

  if (playlistHeadline) {
    playlistHeadline.textContent = `${playlists[0]!.name.toUpperCase()} — ${playlists[0]!.description}`;
  }
  renderAll();

  let prev = performance.now();
  const tickLoop = (now: number): void => {
    const dtMs = now - prev;
    prev = now;
    const snapBefore = deck.getSnapshot();
    if (snapBefore.isPlaying) {
      deck.tick(dtMs);
      const after = deck.getSnapshot();
      if (after.currentTrack) {
        synth.triggerBeatIfDue(
          after.progressMs,
          after.currentTrack.bpm,
          after.volume,
          after.isPlaying
        );
      }
      renderAll();
    }
    requestAnimationFrame(tickLoop);
  };
  requestAnimationFrame(tickLoop);
}

if (typeof window !== "undefined" && typeof document !== "undefined") {
  bootstrap();
}
