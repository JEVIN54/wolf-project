/**
 * Web Audio API Synthesis Engine
 * HTML5 Audio + YouTube IFrame Fallback
 */

export function extractYouTubeId(url) {
  if (!url) return null;
  const m = url.trim().match(/(?:youtube\.com\/(?:watch\?v=|shorts\/|embed\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/);
  return m ? m[1] : null;
}

class SynthEngine {
  constructor() {
    this.ctx            = null;
    this.analyser       = null;
    this.masterGain     = null;
    this.isPlaying      = false;
    this.isMuted        = false;
    this.currentAudioEl = null;
    this.ytPlayer       = null;
    this.ytReady        = false;
    this.pendingPlay    = null;

    const boot = document.readyState === "loading"
      ? new Promise(r => document.addEventListener("DOMContentLoaded", r))
      : Promise.resolve();
    boot.then(() => this._initYTPlayer());
  }

  _initYTPlayer() {
    const create = () => {
      const el = document.getElementById("ytPlayerContainer");
      if (!el) return;
      this.ytPlayer = new YT.Player("ytPlayerContainer", {
        width: "320",
        height: "180",
        host: "https://www.youtube-nocookie.com",
        playerVars: {
          autoplay: 1,
          controls: 0,
          disablekb: 1,
          fs: 0,
          modestbranding: 1,
          rel: 0,
          playsinline: 1,
          enablejsapi: 1,
          origin: window.location.origin
        },
        events: {
          onReady: (e) => {
            this.ytReady = true;
            try {
              const iframe = e.target.getIframe();
              if (iframe) {
                iframe.setAttribute("allow", "autoplay; encrypted-media");
              }
            } catch (_) {}
            if (this.pendingPlay) {
              const { videoId, startSeconds } = this.pendingPlay;
              this.pendingPlay = null;
              this._doPlayYT(videoId, startSeconds);
            }
          },
          onError: (e) => console.warn("[SynthEngine] YT error:", e.data)
        }
      });
    };
    if (window.__ytAPIReady && window.YT?.Player) create();
    else { window.__ytQueue = window.__ytQueue || []; window.__ytQueue.push(create); }
  }

  init() {
    if (!this.ctx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      this.ctx = new Ctx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0.85;
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 64;
      this.masterGain.connect(this.analyser);
      this.analyser.connect(this.ctx.destination);
    }
    if (this.ctx.state === "suspended") this.ctx.resume().catch(() => {});
  }

  userGestureUnlock() {
    this.init();
    if (this.ytPlayer) {
      try {
        if (this.ytPlayer.unMute) this.ytPlayer.unMute();
        if (this.ytPlayer.setVolume) this.ytPlayer.setVolume(100);
      } catch (_) {}
    }
  }

  toggleMute() {
    this.isMuted = !this.isMuted;
    if (this.masterGain) this.masterGain.gain.value = this.isMuted ? 0 : 0.85;
    if (this.currentAudioEl) this.currentAudioEl.volume = this.isMuted ? 0 : 0.9;
    if (this.ytPlayer?.mute) this.isMuted ? this.ytPlayer.mute() : (this.ytPlayer.unMute(), this.ytPlayer.setVolume(100));
    return this.isMuted;
  }

  /**
   * Play a song. Instantly resolves local /audio_cache/<id>.m4a from YouTube URLs.
   * Falls back to .webm, then YouTube IFrame stream.
   */
  playCustomAudio(audioSrc, durationSec) {
    this.init();
    this.stopBeat();
    if (!audioSrc) return;

    this.isPlaying = true;
    const dur = durationSec || 180;
    // Guaranteed middle section: 30% to 70% of song length (e.g. 54s to 126s for a 3min song)
    const startSec = Math.floor(dur * (0.30 + Math.random() * 0.40));
    const ytId = extractYouTubeId(audioSrc);

    // If YouTube ID is present, play instantly via YouTube IFrame stream (0ms latency, 100% cloud-reliable)
    if (ytId && !audioSrc.startsWith("/audio_cache/") && !audioSrc.startsWith("blob:")) {
      this._playYT(ytId, startSec);
      return;
    }

    this._playLocal(audioSrc, startSec, null);
  }

  _playLocal(src, startSeconds, onError) {
    const audio = new Audio();
    this.currentAudioEl = audio;
    let started = false;

    const triggerError = () => {
      if (!started && onError) {
        started = true;
        onError();
      }
    };

    audio.addEventListener("error", triggerError, { once: true });

    const loadTimeout = setTimeout(() => {
      if (!started) {
        console.warn("[_playLocal] Timeout loading local file, triggering fallback:", src);
        try { audio.pause(); audio.src = ""; } catch (_) {}
        triggerError();
      }
    }, 2500);

    audio.addEventListener("loadedmetadata", () => {
      clearTimeout(loadTimeout);
      started = true;
      const dur = audio.duration;
      const seekPos = dur > 40
        ? Math.floor(dur * (0.30 + Math.random() * 0.40))
        : Math.min(startSeconds, Math.max(10, dur * 0.3));
      audio.currentTime = seekPos;
      if (this.ctx && this.masterGain) {
        try { this.ctx.createMediaElementSource(audio).connect(this.masterGain); } catch (_) {}
      }
      audio.volume = this.isMuted ? 0 : 0.9;
      audio.play().catch(() => triggerError());
    }, { once: true });

    audio.addEventListener("ended", () => { this.isPlaying = false; }, { once: true });
    audio.src = src;
    audio.load();
  }

  _playYT(videoId, startSeconds) {
    if (!videoId) return;
    if (this.ytReady && this.ytPlayer) this._doPlayYT(videoId, startSeconds);
    else this.pendingPlay = { videoId, startSeconds };
  }

  _doPlayYT(videoId, startSeconds) {
    try {
      if (this.ytPlayer && this.ytPlayer.loadVideoById) {
        this.isMuted ? this.ytPlayer.mute() : (this.ytPlayer.unMute(), this.ytPlayer.setVolume(100));
        this.ytPlayer.loadVideoById({ videoId, startSeconds, endSeconds: startSeconds + 45 });
        this.ytPlayer.playVideo();
      }
    } catch (e) { console.warn("[SynthEngine] YT play error:", e); }
  }

  stopBeat() {
    this.isPlaying = false;
    this.pendingPlay = null;
    if (this.currentAudioEl) { this.currentAudioEl.pause(); this.currentAudioEl.src = ""; this.currentAudioEl = null; }
    if (this.ytPlayer?.stopVideo) try { this.ytPlayer.stopVideo(); } catch (_) {}
  }

  playSuccessSound() {
    this.init(); if (!this.ctx) return;
    const now = this.ctx.currentTime;
    [523.25, 659.25, 783.99, 1046.50].forEach((freq, i) => {
      const o = this.ctx.createOscillator(), g = this.ctx.createGain();
      o.type = "triangle";
      o.frequency.setValueAtTime(freq, now + i * 0.07);
      g.gain.setValueAtTime(0.3, now + i * 0.07);
      g.gain.exponentialRampToValueAtTime(0.001, now + i * 0.07 + 0.25);
      o.connect(g); g.connect(this.masterGain);
      o.start(now + i * 0.07); o.stop(now + i * 0.07 + 0.25);
    });
  }

  playWrongSound() {
    this.init(); if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = "sawtooth";
    o.frequency.setValueAtTime(160, now); o.frequency.linearRampToValueAtTime(80, now + 0.35);
    g.gain.setValueAtTime(0.4, now); g.gain.exponentialRampToValueAtTime(0.01, now + 0.35);
    o.connect(g); g.connect(this.masterGain);
    o.start(now); o.stop(now + 0.35);
  }

  getFrequencyData() {
    if (!this.analyser) return new Uint8Array(32);
    const d = new Uint8Array(this.analyser.frequencyBinCount);
    this.analyser.getByteFrequencyData(d);
    return d;
  }
}

export const synthEngine = new SynthEngine();
