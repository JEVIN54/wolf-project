/**
 * Game Engine — Artist Song Quiz
 */

import { synthEngine } from "./synthEngine.js";

// Distractor song titles when fewer than 4 songs available
const DISTRACTORS = [
  "Hayatım Böyle Geçti", "Yalnız Değilim", "Karanlık Sokaklar",
  "İstanbul Geceleri", "Sahte Gülüşler", "Betondan Kaleler",
  "Gece Yarısı", "Beton Eller", "Şehrin Işıkları", "Son Nefes",
  "Duman Altında", "Kül Oldu Her Şey", "Kayıp Şehir", "Yankı",
  "Sessizlik", "Fırtına Öncesi", "Yıkık Duvarlar", "Çığlık"
];

export class GameEngine {
  constructor() {
    this.nickname     = localStorage.getItem("ceg_quiz_nickname") || "Oyuncu";
    this.mode         = "classic";
    this.questions    = [];
    this.currentIndex = 0;
    this.score        = 0;
    this.streak       = 0;
    this.maxStreak    = 0;
    this.correctCount = 0;
    this.timer        = 15;
    this.timerInterval = null;
    this.hintUsedForCurrent = false;
    this.songPool     = [];   // full pool for generating wrong options
    this.leaderboard  = this.loadLeaderboard();
    this.artistName   = "";
  }

  saveNickname(nick) {
    this.nickname = nick || "Oyuncu";
    localStorage.setItem("ceg_quiz_nickname", this.nickname);
  }

  loadLeaderboard() {
    try {
      return JSON.parse(localStorage.getItem("ceg_quiz_leaderboard") || "[]");
    } catch { return []; }
  }

  saveLeaderboard() {
    localStorage.setItem("ceg_quiz_leaderboard", JSON.stringify(this.leaderboard));
  }

  addLeaderboardRecord() {
    const acc = Math.round((this.correctCount / Math.max(1, this.questions.length)) * 100);
    const nick = (this.nickname || "Oyuncu").trim();

    const entry = {
      id:        "entry-" + Date.now(),
      nickname:  nick,
      score:     this.score,
      artist:    this.artistName,
      mode:      this.mode === "classic" ? "Klasik" : this.mode === "timeattack" ? "Zamana Karşı" : "Hardcore",
      accuracy:  acc,
      maxStreak: this.maxStreak,
      date:      new Date().toLocaleDateString("tr-TR") + " " +
                 new Date().toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" })
    };

    const idx = this.leaderboard.findIndex(e => e.nickname.toLowerCase() === nick.toLowerCase());
    if (idx !== -1) {
      if (this.score > this.leaderboard[idx].score) this.leaderboard[idx] = entry;
    } else {
      this.leaderboard.push(entry);
    }

    this.leaderboard.sort((a, b) => b.score - a.score);
    this.leaderboard = this.leaderboard.slice(0, 20);
    this.saveLeaderboard();
  }

  startNewGame(mode, songs, artistName = "") {
    this.mode         = mode;
    this.artistName   = artistName;
    this.score        = 0;
    this.streak       = 0;
    this.maxStreak    = 0;
    this.correctCount = 0;
    this.currentIndex = 0;
    this.hintUsedForCurrent = false;
    this.songPool     = [...songs];
    this.questions    = this._shuffle([...songs]);

    if (mode === "classic" && this.questions.length > 10) {
      this.questions = this.questions.slice(0, 10);
    }
  }

  getCurrentQuestion() {
    return this.questions[this.currentIndex] || null;
  }

  generateOptions(correct) {
    const wrong = this._shuffle(this.songPool.filter(s => s.id !== correct.id));
    const opts  = [{ id: correct.id, title: correct.title }];

    for (const s of wrong) {
      if (opts.length >= 4) break;
      if (!opts.some(o => o.title === s.title)) {
        opts.push({ id: s.id, title: s.title });
      }
    }

    const distShuffled = this._shuffle([...DISTRACTORS]);
    let di = 0;
    while (opts.length < 4 && di < distShuffled.length) {
      const t = distShuffled[di++];
      if (!opts.some(o => o.title === t)) {
        opts.push({ id: "d-" + di, title: t });
      }
    }

    return this._shuffle(opts);
  }

  checkAnswer(selectedId) {
    const current = this.getCurrentQuestion();
    if (!current) return { isCorrect: false };

    this.stopTimer();
    const isCorrect = selectedId === current.id;

    if (isCorrect) {
      this.streak++;
      this.correctCount++;
      if (this.streak > this.maxStreak) this.maxStreak = this.streak;

      const timeBonus   = Math.max(0, this.timer) * 10;
      const multiplier  = this.streak >= 5 ? 2 : this.streak >= 3 ? 1.5 : 1;
      let earned        = Math.round((100 + timeBonus) * multiplier);
      if (this.hintUsedForCurrent) earned = Math.max(20, earned - 50);

      this.score += earned;
      synthEngine.playSuccessSound();
      this.hintUsedForCurrent = false;
      return { isCorrect: true, correctSong: current, earnedPoints: earned };
    } else {
      this.streak = 0;
      synthEngine.playWrongSound();
      this.hintUsedForCurrent = false;
      return { isCorrect: false, correctSong: current, earnedPoints: 0 };
    }
  }

  useHint() {
    if (this.hintUsedForCurrent || this.score < 50) return false;
    this.score = Math.max(0, this.score - 50);
    this.hintUsedForCurrent = true;
    return true;
  }

  nextQuestion() {
    this.currentIndex++;
    this.hintUsedForCurrent = false;
    return this.currentIndex < this.questions.length;
  }

  startTimer(seconds, onTick, onExpire) {
    this.stopTimer();
    this.timer = seconds;
    if (onTick) onTick(this.timer);
    this.timerInterval = setInterval(() => {
      this.timer--;
      if (onTick) onTick(this.timer);
      if (this.timer <= 0) { this.stopTimer(); if (onExpire) onExpire(); }
    }, 1000);
  }

  stopTimer() {
    if (this.timerInterval) { clearInterval(this.timerInterval); this.timerInterval = null; }
  }

  _shuffle(arr) { return arr.sort(() => Math.random() - 0.5); }
}
