/**
 * HTML5 Canvas Audio Frequency Visualizer
 */

import { synthEngine } from "./synthEngine.js";

class AudioVisualizer {
  constructor(canvasId) {
    this.canvas = document.getElementById(canvasId);
    if (!this.canvas) return;
    this.ctx    = this.canvas.getContext("2d");
    this.animId = null;
    this.resize();
    window.addEventListener("resize", () => this.resize());
  }

  resize() {
    if (!this.canvas) return;
    this.canvas.width  = this.canvas.clientWidth  || 500;
    this.canvas.height = this.canvas.clientHeight || 100;
  }

  start() {
    this.stop();
    const render = () => { this.draw(); this.animId = requestAnimationFrame(render); };
    render();
  }

  stop() {
    if (this.animId) { cancelAnimationFrame(this.animId); this.animId = null; }
    if (this.ctx && this.canvas) this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }

  draw() {
    if (!this.ctx || !this.canvas) return;
    const W = this.canvas.width, H = this.canvas.height;
    const freq = synthEngine.getFrequencyData();
    this.ctx.clearRect(0, 0, W, H);

    const bars = 32;
    const bw   = (W / bars) - 2;

    for (let i = 0; i < bars; i++) {
      const val  = freq[i] || 10;
      const pct  = val / 255;
      const bh   = Math.max(4, pct * (H - 16));
      const x    = i * (bw + 2) + 1;
      const y    = H - bh - 8;

      const grad = this.ctx.createLinearGradient(0, H, 0, 0);
      grad.addColorStop(0, "#00ff88");
      grad.addColorStop(0.5, "#00e5ff");
      grad.addColorStop(1, "#9d00ff");

      this.ctx.fillStyle  = grad;
      this.ctx.shadowBlur = val > 80 ? 10 : 0;
      this.ctx.shadowColor = "#00ff88";

      this.ctx.beginPath();
      this.ctx.roundRect(x, y, bw, bh, [3, 3, 0, 0]);
      this.ctx.fill();
    }
    this.ctx.shadowBlur = 0;
  }
}

const _viz = new AudioVisualizer("audioVisualizer");

export function startVisualizer() { _viz.start(); }
export function stopVisualizer()  { _viz.stop();  }
