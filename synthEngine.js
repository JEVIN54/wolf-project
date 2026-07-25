/**
 * SynthEngine — YouTube IFrame tabanlı müzik motoru
 * Şarkılar doğrudan YouTube üzerinden oynatılır (indirme yok)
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
    this.ytPlayer       = null;
    this.ytReady        = false;
    this.pendingPlay    = null;

    const boot = document.readyState === 'loading'
      ? new Promise(r => document.addEventListener('DOMContentLoaded', r))
      : Promise.resolve();
    boot.then(() => this._initYTPlayer());
  }

  _initYTPlayer() {
    const create = () => {
      const el = document.getElementById('ytPlayerContainer');
      if (!el) return;

      this.ytPlayer = new YT.Player('ytPlayerContainer', {
        width: '200',
        height: '113',
        playerVars: {
          autoplay: 0,
          mute: 1,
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
                iframe.setAttribute('allow', 'autoplay; encrypted-media; picture-in-picture');
                iframe.style.width = '0';
                iframe.style.height = '0';
                iframe.style.position = 'absolute';
                iframe.style.opacity = '0';
              }
            } catch (_) {}
            if (this.pendingPlay) {
              const { videoId, startSeconds } = this.pendingPlay;
              this.pendingPlay = null;
              this._doPlayYT(videoId, startSeconds);
            }
          },
          onStateChange: (e) => {
            // YT.PlayerState.PLAYING = 1
            if (e.data === 1) {
              this.isPlaying = true;
            }
          },
          onError: (e) => {
            console.warn('[SynthEngine] YT error:', e.data);
            this.isPlaying = false;
          }
        }
      });
    };

    if (window.__ytAPIReady && window.YT?.Player) create();
    else { window.__ytQueue = window.__ytQueue || []; window.__ytQueue.push(create); }
  }

  init() {
    if (!this.ctx) {
      try {
        const Ctx = window.AudioContext || window.webkitAudioContext;
        this.ctx = new Ctx();
        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = 0.85;
        this.analyser = this.ctx.createAnalyser();
        this.analyser.fftSize = 64;
        this.masterGain.connect(this.analyser);
        this.analyser.connect(this.ctx.destination);
      } catch (e) {
        console.warn('[SynthEngine] AudioContext init failed:', e);
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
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
    if (this.ytPlayer) {
      try {
        if (this.isMuted) this.ytPlayer.mute();
        else { this.ytPlayer.unMute(); this.ytPlayer.setVolume(100); }
      } catch (_) {}
    }
    return this.isMuted;
  }

  /**
   * Şarkıyı YouTube üzerinden oynat.
   * audioSrc: YouTube URL veya video ID içeren string
   * durationSec: toplam süre (saniye)
   */
  playCustomAudio(audioSrc, durationSec) {
    this.init();
    this.stopBeat();
    if (!audioSrc) return;

    this.isPlaying = true;
    const dur = durationSec || 180;
    // Şarkının ortasından başla (%30 - %70)
    const startSec = Math.floor(dur * (0.30 + Math.random() * 0.40));
    const ytId = extractYouTubeId(audioSrc) || audioSrc;

    if (ytId && ytId.length === 11) {
      this._playYT(ytId, startSec);
    }
  }

  _playYT(videoId, startSeconds) {
    if (!videoId) return;
    if (this.ytReady && this.ytPlayer) {
      this._doPlayYT(videoId, startSeconds);
    } else {
      this.pendingPlay = { videoId, startSeconds };
    }
  }

  _doPlayYT(videoId, startSeconds) {
    try {
      if (this.ytPlayer && this.ytPlayer.loadVideoById) {
        // Always mute first — required by iOS Safari for programmatic play
        this.ytPlayer.mute();
        this.ytPlayer.loadVideoById({
          videoId,
          startSeconds,
          endSeconds: startSeconds + 45
        });
        // After a short delay, unmute — this works because loadVideoById
        // counts as a continuation of the user gesture chain on mobile
        setTimeout(() => {
          try {
            this.ytPlayer.playVideo();
            if (!this.isMuted) {
              this.ytPlayer.unMute();
              this.ytPlayer.setVolume(100);
            }
          } catch (_) {}
        }, 500);
      }
    } catch (e) {
      console.warn('[SynthEngine] YT play error:', e);
    }
  }

  stopBeat() {
    this.isPlaying = false;
    this.pendingPlay = null;
    if (this.ytPlayer) {
      try { this.ytPlayer.stopVideo(); } catch (_) {}
    }
  }

  playSuccessSound() {
    this.init();
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    [523.25, 659.25, 783.99, 1046.50].forEach((freq, i) => {
      const o = this.ctx.createOscillator(), g = this.ctx.createGain();
      o.type = 'triangle';
      o.frequency.setValueAtTime(freq, now + i * 0.07);
      g.gain.setValueAtTime(0.3, now + i * 0.07);
      g.gain.exponentialRampToValueAtTime(0.001, now + i * 0.07 + 0.25);
      o.connect(g); g.connect(this.masterGain);
      o.start(now + i * 0.07); o.stop(now + i * 0.07 + 0.25);
    });
  }

  playWrongSound() {
    this.init();
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(160, now);
    o.frequency.linearRampToValueAtTime(80, now + 0.35);
    g.gain.setValueAtTime(0.4, now);
    g.gain.exponentialRampToValueAtTime(0.01, now + 0.35);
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
