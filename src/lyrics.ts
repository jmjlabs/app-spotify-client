import type { LrcLine } from "./types";

const LRC_TIMESTAMP_REGEX = /\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]/g;

/**
 * Parses standard `.lrc` synchronized lyrics (including multi-timestamp chorus lines
 * like `[00:12.50][00:44.50] Hook line`) into chronologically sorted `LrcLine[]`.
 */
export function parseLrcLyrics(rawLrc: string): LrcLine[] {
  const lines = rawLrc.replace(/\r\n/g, "\n").split("\n");
  const parsed: LrcLine[] = [];

  for (const rawLine of lines) {
    LRC_TIMESTAMP_REGEX.lastIndex = 0;
    const timestamps: number[] = [];
    let match: RegExpExecArray | null;
    let lastIndex = 0;

    while ((match = LRC_TIMESTAMP_REGEX.exec(rawLine)) !== null) {
      const mins = Number.parseInt(match[1]!, 10);
      const secs = Number.parseInt(match[2]!, 10);
      const fracRaw = match[3] ?? "0";
      const ms = Number.parseInt(fracRaw.padEnd(3, "0").slice(0, 3), 10);
      timestamps.push(mins * 60_000 + secs * 1000 + ms);
      lastIndex = LRC_TIMESTAMP_REGEX.lastIndex;
    }

    if (timestamps.length === 0) continue;
    const lyricText = rawLine.slice(lastIndex).trim();

    for (const timeMs of timestamps) {
      parsed.push({ timeMs, text: lyricText });
    }
  }

  return parsed.sort((a, b) => a.timeMs - b.timeMs);
}

/**
 * Binary-searches `lines` in O(log N) to find the index of the active lyric line
 * at playback position `progressMs` (`-1` before the first timestamp).
 */
export function findActiveLyricIndex(
  lines: ReadonlyArray<LrcLine>,
  progressMs: number
): number {
  if (lines.length === 0 || progressMs < lines[0]!.timeMs) {
    return -1;
  }

  let lo = 0;
  let hi = lines.length - 1;
  let ans = 0;

  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    if (lines[mid]!.timeMs <= progressMs) {
      ans = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }

  return ans;
}
