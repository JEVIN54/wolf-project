/**
 * Custom Audio Manager - Ultra-Fast Instant Addition & Dual Pools
 */

export function cleanSongTitle(rawTitle) {
  if (!rawTitle) return "Ceg - Beat Track";
  let clean = rawTitle.trim();
  clean = clean.replace(/[\(\[\{](official|audio|video|lyric|lyrics|hq|hd|4k|320kbps|clip|muzik|müzik|video klip|prod).*?[\)\]\}]/gi, "");
  clean = clean.replace(/\b(Official Video|Official Audio|Official Music Video|Lyric Video|Audio|HD|4K|Video Klip)\b/gi, "");
  clean = clean.replace(/\s+/g, " ").trim();
  return clean || rawTitle;
}

export async function fetchTitleFromVideoUrl(url) {
  if (!url) return "Ceg - Beat Track";
  const trimmedUrl = url.trim();

  if (trimmedUrl.includes("youtube.com") || trimmedUrl.includes("youtu.be")) {
    try {
      const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(trimmedUrl)}&format=json`;
      const res = await fetch(oembedUrl);
      if (res.ok) {
        const data = await res.json();
        if (data && data.title) {
          return cleanSongTitle(data.title);
        }
      }
    } catch (e) {
      console.warn("[CustomAudio] oEmbed warning:", e);
    }
  }

  return "Ceg - Beat Şarkısı";
}

export class CustomAudioStore {
  constructor() {
    this.customSongs = this.loadCustomSongs();
    this._prefetchAudioCache();
  }

  loadCustomSongs() {
    try {
      const saved = localStorage.getItem("ceg_custom_beats");
      return saved ? JSON.parse(saved) : [];
    } catch (e) {
      return [];
    }
  }

  saveCustomSongs() {
    try {
      const serializable = this.customSongs.map(s => ({
        id: s.id,
        title: s.title,
        customUrl: s.customUrl || null,
        fullAudioUrl: s.fullAudioUrl || null,
        isCustom: true
      }));
      localStorage.setItem("ceg_custom_beats", JSON.stringify(serializable));
    } catch (e) {
      console.warn("[CustomAudio] Save warning:", e);
    }
  }

  /**
   * Background audio prefetch for newly added links
   */
  _prefetchAudioCache() {
    for (const song of this.customSongs) {
      if (!song.fullAudioUrl && song.customUrl) {
        fetch(`/api/fetch_song?url=${encodeURIComponent(song.customUrl)}`)
          .then(res => res.json())
          .then(data => {
            if (data.status === "ok" && data.audioUrl) {
              song.fullAudioUrl = data.audioUrl;
              if (data.title) song.title = cleanSongTitle(data.title);
              this.saveCustomSongs();
            }
          })
          .catch(() => {});
      }
    }
  }

  /**
   * Add a YouTube URL INSTANTLY (< 200ms).
   * Title fetched in milliseconds via oEmbed, added to list immediately.
   */
  async addUrlBeat(url) {
    if (!url || !url.trim()) throw new Error("Geçerli bir URL girin.");

    const trimmedUrl = url.trim();

    // Check duplicate
    const existing = this.customSongs.find(s => s.customUrl === trimmedUrl);
    if (existing) return existing;

    // Fast Title Fetch (oEmbed ~ 200ms)
    const title = await fetchTitleFromVideoUrl(trimmedUrl);

    const newSong = {
      id: "url-beat-" + Date.now(),
      title: title,
      artist: "Ceg",
      album: "Link Koleksiyonu",
      customUrl: trimmedUrl,
      fullAudioUrl: null,
      isCustom: true
    };

    this.customSongs.push(newSong);
    this.saveCustomSongs();

    // Background prefetch audio file from Python server
    this._prefetchAudioCache();

    return newSong;
  }

  getCustomSongs() {
    return this.customSongs;
  }

  /**
   * Havuz 1: Şarkı Tahmin Etme (Orijinal Vokalli)
   */
  getFullSongPool() {
    return this.customSongs.map(s => ({
      ...s,
      playbackUrl: s.fullAudioUrl || s.customUrl
    }));
  }

  /**
   * Havuz 2: Beat Tahmin Etme (Vokalsiz Beat Havuzu - Canlı Mid-Side DSP)
   */
  getBeatOnlyPool() {
    return this.customSongs.map(s => ({
      ...s,
      playbackUrl: s.fullAudioUrl || s.customUrl
    }));
  }

  removeCustomBeat(id) {
    this.customSongs = this.customSongs.filter(s => s.id !== id);
    this.saveCustomSongs();
  }

  clearAllSongs() {
    this.customSongs = [];
    localStorage.removeItem("ceg_custom_beats");
  }
}
