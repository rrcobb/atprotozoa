// track.js — pure helpers: turn a SoundCloud widget "sound" into a play,
// decide when a listen counts, and build the teal / rocksky records.

// SoundCloud uploads are often titled "Artist - Title". When that shape is
// there (and the option is on), the left side is the artist; otherwise the
// uploader's username is.
export function parseTrack(sound, splitTitle = true) {
  const title = String(sound?.title || "").trim();
  const uploader = String(sound?.user?.username || sound?.user?.full_name || "").trim();
  if (splitTitle) {
    const m = title.match(/^(.{1,80}?)\s+[-–—]\s+(.+)$/);
    if (m) return { artist: m[1].trim(), track: m[2].trim(), uploader, split: true };
  }
  return { artist: uploader || "unknown artist", track: title || "untitled", uploader, split: false };
}

// Last.fm's rule: half the track, or four minutes, whichever comes first,
// and never under 30 seconds (tracks shorter than that don't scrobble at all).
export function thresholdMs(durationMs) {
  if (!(durationMs > 30000)) return Infinity;
  return Math.max(30000, Math.min(durationMs / 2, 240000));
}

// Accumulates real listening time from the widget's progress events, so
// seeking forward doesn't count as listening.
export class Listen {
  constructor(sound, startedAt = Date.now()) {
    this.sound = sound;
    this.startedAt = startedAt;
    this.listenedMs = 0;
    this.lastPos = null;
    this.scrobbled = false;
  }
  pause() { this.lastPos = null; }
  progress(posMs) {
    // a normal tick moves forward a little; a jump (seek) or rewind adds nothing
    if (this.lastPos != null) {
      const d = posMs - this.lastPos;
      if (d > 0 && d < 3000) this.listenedMs += d;
    }
    this.lastPos = posMs;
    return this.due();
  }
  due() {
    return !this.scrobbled && this.listenedMs >= thresholdMs(this.sound?.duration);
  }
}

export function tealRecord(sound, opts = {}) {
  const { artist, track, uploader } = parseTrack(sound, opts.splitTitle);
  const startedAt = new Date(opts.startedAt ?? Date.now()).toISOString();
  const rec = {
    $type: "fm.teal.alpha.feed.play",
    trackName: track,
    artists: [{ artistName: artist }],
    artistNames: [artist],
    playedTime: startedAt,
    musicServiceBaseDomain: "soundcloud.com",
    submissionClientAgent: "soundcloud-scrobbler/1.0 (soundcloud-scrobbler.bisks.net)",
  };
  if (sound?.permalink_url) rec.originUrl = sound.permalink_url;
  if (sound?.duration > 0) rec.duration = Math.round(sound.duration / 1000);
  if (uploader && uploader !== artist) rec.releaseName = uploader; // no album on SoundCloud; the uploader's name stands in
  return rec;
}

export function rockskyRecord(sound, opts = {}) {
  const { artist, track, uploader } = parseTrack(sound, opts.splitTitle);
  const rec = {
    $type: "app.rocksky.scrobble",
    title: track,
    artist,
    albumArtist: artist,
    album: uploader && uploader !== artist ? uploader : track, // singles: album is the track name
    duration: Math.round((sound?.duration || 0) / 1000),
    createdAt: new Date(opts.startedAt ?? Date.now()).toISOString(),
  };
  if (sound?.genre) rec.genre = sound.genre;
  if (sound?.artwork_url) rec.albumArt = String(sound.artwork_url).replace("-large.", "-t500x500.");
  if (sound?.release_date || sound?.created_at) {
    const y = new Date(sound.release_date || sound.created_at).getUTCFullYear();
    if (y) rec.year = y;
  }
  return rec;
}
