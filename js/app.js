/**
 * app.js — Artist Song Quiz
 * Girişte sanatçı ismi sorulur, YouTube'dan şarkılar çekilir, oynanır.
 */

import { GameEngine } from "./gameEngine.js";
import { synthEngine } from "./synthEngine.js";
import { startVisualizer, stopVisualizer } from "./visualizer.js";

const engine = new GameEngine();

// ── Element helpers ──────────────────────────────────────────────────────────
const $  = id => document.getElementById(id);

// show/hide: modals use .active class, all others use .hidden class
function show(el) {
  if (!el) return;
  if (el.classList.contains("modal")) el.classList.add("active");
  else el.classList.remove("hidden");
}
function hide(el) {
  if (!el) return;
  if (el.classList.contains("modal")) el.classList.remove("active");
  else el.classList.add("hidden");
}

// ── Screens ──────────────────────────────────────────────────────────────────
const screens = {
  home:    $("screenHome"),
  loading: $("screenLoading"),
  quiz:    $("screenQuiz"),
  results: $("screenResults"),
};

function showScreen(name) {
  Object.values(screens).forEach(s => s.classList.remove("active"));
  screens[name].classList.add("active");
}

// ── State ───────────────────────────────────────────────────────────────────
let currentMode    = "classic";
let loadedSongs    = [];
let currentArtist  = "";

// ── Home screen — mode cards ─────────────────────────────────────────────────
document.querySelectorAll(".mode-card").forEach(card => {
  card.querySelector(".mode-start-btn")?.addEventListener("click", () => {
    currentMode = card.dataset.mode;
    openArtistModal();
  });
});

// ── Artist Modal ─────────────────────────────────────────────────────────────
function openArtistModal() {
  $("inputArtist").value = "";
  $("artistSearchError").textContent = "";
  show($("modalArtist"));
  setTimeout(() => $("inputArtist").focus(), 120);
}

$("inputArtist").addEventListener("keydown", e => {
  if (e.key === "Enter") startArtistSearch();
});

$("btnSearchArtist").addEventListener("click", startArtistSearch);

async function startArtistSearch() {
  const name = $("inputArtist").value.trim();
  if (!name) {
    $("artistSearchError").textContent = "Lütfen bir sanatçı adı gir.";
    return;
  }

  hide($("modalArtist"));
  currentArtist = name;
  $("loadingArtistName").textContent = name;
  $("loadingStatus").textContent = "YouTube'da aranıyor...";
  $("loadingProgress").style.width = "0%";
  showScreen("loading");

  try {
    const resp = await fetch(`/api/search_artist?name=${encodeURIComponent(name)}`);
    const data = await resp.json();

    if (data.error) throw new Error(data.error);
    if (!data.songs || data.songs.length < 2) {
      throw new Error(`'${name}' için yeterli şarkı bulunamadı. Farklı bir isim dene.`);
    }

    loadedSongs = data.songs;
    $("loadingStatus").textContent = `${loadedSongs.length} şarkı bulundu! İndiriliyor...`;

    // Show loaded song list
    renderLoadingSongs(loadedSongs);

    // Wait for audio files to be ready (poll for first N songs)
    await waitForDownloads(loadedSongs, progress => {
      $("loadingProgress").style.width = progress + "%";
      const ready = Math.round(loadedSongs.length * progress / 100);
      $("loadingStatus").textContent = `${ready}/${loadedSongs.length} şarkı hazır...`;
    });

    startQuiz();
  } catch (err) {
    console.error("[Artist Search]", err);
    showScreen("home");
    show($("modalArtist"));
    $("artistSearchError").textContent = err.message || "Bir hata oluştu.";
  }
}

function renderLoadingSongs(songs) {
  const ul = $("loadingSongList");
  ul.innerHTML = songs.map(s =>
    `<li id="lsong-${s.id}"><i class="fa-solid fa-spinner spin-sm"></i> ${s.title}</li>`
  ).join("");
}

async function waitForDownloads(songs, onProgress) {
  const MIN_READY    = 2;    // minimum songs needed to start
  const TARGET_READY = Math.min(songs.length, 6); // ideal target
  const MAX_WAIT_MS  = 45000; // never wait more than 45s
  const POLL_MS      = 2000;
  const delay = ms => new Promise(r => setTimeout(r, ms));

  const readySet = new Set();
  const startTime = Date.now();
  onProgress(0);

  while (readySet.size < TARGET_READY) {
    // Check all songs in parallel
    const checks = songs.map(async s => {
      if (readySet.has(s.id)) return;
      const ok = await checkAudioReady(s.id);
      if (ok) {
        readySet.add(s.id);
        const li = document.getElementById(`lsong-${s.id}`);
        if (li) li.innerHTML = `<i class="fa-solid fa-check text-success"></i> ${s.title}`;
      }
    });
    await Promise.all(checks);

    const pct = Math.round((readySet.size / TARGET_READY) * 100);
    onProgress(Math.min(pct, 99));

    // If we have minimum and timed out, start anyway (fallback to YT stream)
    const elapsed = Date.now() - startTime;
    if (readySet.size >= MIN_READY && elapsed > MAX_WAIT_MS) {
      console.warn(`[waitForDownloads] Timeout — starting with ${readySet.size} ready songs`);
      break;
    }
    // If we've been waiting and have minimum, keep going but don't block game start
    if (readySet.size >= TARGET_READY) break;

    await delay(POLL_MS);
  }
  onProgress(100);
}

async function checkAudioReady(videoId) {
  try {
    const r = await fetch(`/api/check_ready?id=${encodeURIComponent(videoId)}`);
    if (!r.ok) return false;
    const data = await r.json();
    return data.ready === true;
  } catch (_) {
    return false;
  }
}


// ── Start Quiz ───────────────────────────────────────────────────────────────
function startQuiz() {
  // Filter songs that have audio ready
  const readySongs = loadedSongs.filter(s => true); // all included; fallback to YT stream

  if (readySongs.length < 2) {
    showScreen("home");
    show($("modalArtist"));
    $("artistSearchError").textContent = "Yeterli şarkı indirilemedi. Tekrar dene.";
    return;
  }

  engine.startNewGame(currentMode, readySongs, currentArtist);
  $("quizPlayerNick").textContent = engine.nickname;
  $("quizArtistBadge").textContent = currentArtist;
  showScreen("quiz");
  loadQuestion();
}

// ── Load Question ─────────────────────────────────────────────────────────────
function loadQuestion() {
  const q = engine.getCurrentQuestion();
  if (!q) { endGame(); return; }

  engine.stopTimer();
  synthEngine.stopBeat();
  stopVisualizer();

  // Update progress
  const total = engine.questions.length;
  const idx   = engine.currentIndex;
  $("quizQuestionCount").textContent = `${idx + 1}/${total}`;
  $("quizProgressBar").style.width = `${((idx) / total) * 100}%`;
  $("quizScore").textContent = engine.score;
  $("quizStreak").textContent = `×${engine.streak + 1}`;

  // Cover art
  const coverEl = $("coverArt");
  if (q.thumbnail) {
    coverEl.innerHTML = `<img src="${q.thumbnail}" alt="" style="width:100%;height:100%;object-fit:cover;border-radius:50%;">`;
  } else {
    coverEl.innerHTML = `<i class="fa-solid fa-music question-mark"></i>`;
  }

  // Options
  const options = engine.generateOptions(q);
  const grid    = $("optionsGrid");
  grid.innerHTML = options.map(opt =>
    `<button class="option-btn" data-id="${opt.id}" id="opt-${opt.id.replace(/[^a-z0-9]/gi, '_')}">
       ${opt.title}
     </button>`
  ).join("");

  grid.querySelectorAll(".option-btn").forEach(btn => {
    btn.addEventListener("click", () => handleAnswer(btn.dataset.id));
  });

  // Hint reset
  hide($("hintBox"));
  $("btnUseHint").disabled = false;

  // Play audio
  const audioSrc = _resolveAudioSrc(q);
  $("audioStatusOverlay").textContent = "⏳ Yükleniyor...";
  show($("audioStatusOverlay"));

  synthEngine.playCustomAudio(audioSrc, q.duration);

  // Start timer after short delay (let audio boot)
  setTimeout(() => {
    hide($("audioStatusOverlay"));
    startVisualizer(synthEngine);
    $("vinylDisc").classList.add("spinning");

    const timerSec = currentMode === "hardcore" ? 8 : currentMode === "timeattack" ? 12 : 15;
    engine.startTimer(
      timerSec,
      t => {
        $("quizTimer").textContent = t;
        $("timerBox").className = "topbar-item timer-item" + (t <= 5 ? " danger" : t <= 8 ? " warning" : "");
      },
      () => handleAnswer(null)  // time expired → wrong
    );
  }, 800);
}

function _resolveAudioSrc(song) {
  if (song.audioUrl) return song.audioUrl;
  return `https://www.youtube.com/watch?v=${song.id}`;
}

// ── Handle Answer ─────────────────────────────────────────────────────────────
let answerLocked = false;

function handleAnswer(selectedId) {
  if (answerLocked) return;
  answerLocked = true;

  const result = engine.checkAnswer(selectedId);
  synthEngine.stopBeat();
  stopVisualizer();
  $("vinylDisc").classList.remove("spinning");

  // Highlight buttons
  document.querySelectorAll(".option-btn").forEach(btn => {
    btn.disabled = true;
    if (btn.dataset.id === result.correctSong.id) {
      btn.classList.add("correct");
    } else if (btn.dataset.id === selectedId && !result.isCorrect) {
      btn.classList.add("wrong");
    }
  });

  // Score flash
  if (result.isCorrect && result.earnedPoints > 0) {
    const el = $("quizScore");
    el.textContent = engine.score;
    el.classList.add("score-pop");
    setTimeout(() => el.classList.remove("score-pop"), 400);
  }

  // Reveal cover with song name
  $("coverArt").innerHTML = `
    <img src="${result.correctSong.thumbnail || ''}" alt="" style="width:100%;height:100%;object-fit:cover;border-radius:50%;">
  `;
  $("questionTitle").textContent = result.isCorrect ? `✅ ${result.correctSong.title}` : `❌ ${result.correctSong.title}`;

  // Advance after 2 seconds
  setTimeout(() => {
    answerLocked = false;
    const hasNext = engine.nextQuestion();
    if (hasNext) loadQuestion();
    else endGame();
  }, 2000);
}

// ── Replay ────────────────────────────────────────────────────────────────────
$("btnReplayBeat").addEventListener("click", () => {
  const q = engine.getCurrentQuestion();
  if (!q || answerLocked) return;
  const src = _resolveAudioSrc(q);
  synthEngine.playCustomAudio(src, q.duration);
});

// ── Hint ──────────────────────────────────────────────────────────────────────
$("btnUseHint").addEventListener("click", () => {
  if (engine.useHint()) {
    const q = engine.getCurrentQuestion();
    if (q) {
      $("hintText").textContent = q.title[0] + q.title.slice(1).replace(/[a-zA-ZığüşöçĞÜŞÖÇİ]/g, "•");
      show($("hintBox"));
      $("btnUseHint").disabled = true;
      $("quizScore").textContent = engine.score;
    }
  }
});

// ── Quit ──────────────────────────────────────────────────────────────────────
$("btnQuitQuiz").addEventListener("click", () => {
  if (confirm("Quizi bırakmak istiyor musun?")) endGame();
});

// ── End Game ──────────────────────────────────────────────────────────────────
function endGame() {
  engine.stopTimer();
  synthEngine.stopBeat();
  stopVisualizer();

  engine.addLeaderboardRecord();

  $("finalScore").textContent  = engine.score;
  $("resCorrect").textContent  = `${engine.correctCount}/${engine.questions.length}`;
  $("resMaxStreak").textContent = engine.maxStreak;
  $("resAccuracy").textContent = Math.round((engine.correctCount / Math.max(1, engine.questions.length)) * 100) + "%";
  $("resArtistName").textContent = currentArtist;

  const pct = engine.correctCount / Math.max(1, engine.questions.length);
  let badge = "TAMAMLANDI!";
  if (pct === 1) badge = "🔥 MÜKEMMEL!";
  else if (pct >= 0.8) badge = "🏆 HARİKA!";
  else if (pct >= 0.5) badge = "👏 İYİ İŞ!";
  $("resultsBadge").textContent = badge;

  showScreen("results");
}

// ── Results buttons ───────────────────────────────────────────────────────────
$("btnPlayAgain").addEventListener("click", () => {
  engine.startNewGame(currentMode, loadedSongs, currentArtist);
  showScreen("quiz");
  loadQuestion();
});

$("btnChangeArtist").addEventListener("click", () => {
  loadedSongs = [];
  showScreen("home");
  openArtistModal();
});

$("btnBackToHome").addEventListener("click", () => {
  loadedSongs = [];
  showScreen("home");
});

// ── Header buttons ────────────────────────────────────────────────────────────
$("btnChangeNick").addEventListener("click", () => {
  show($("modalNickname"));
  $("inputNickname").value = engine.nickname;
  $("headerNickDisplay").textContent = engine.nickname;
});

$("btnConfirmNick").addEventListener("click", () => {
  const v = $("inputNickname").value.trim();
  if (!v) { $("inputNickname").focus(); return; }
  engine.saveNickname(v);
  $("headerNickDisplay").textContent = engine.nickname;
  hide($("modalNickname"));
});

$("inputNickname").addEventListener("keydown", e => {
  if (e.key === "Enter") $("btnConfirmNick").click();
});

$("btnLeaderboard").addEventListener("click", () => renderLeaderboard());

function renderLeaderboard() {
  const tbody = $("leaderboardTbody");
  const lb = engine.leaderboard;
  if (!lb.length) {
    tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;padding:20px;color:var(--text-3)">Henüz skor yok.</td></tr>`;
  } else {
    tbody.innerHTML = lb.map((e, i) => `
      <tr class="${i === 0 ? 'top-1' : i === 1 ? 'top-2' : i === 2 ? 'top-3' : ''}">
        <td>${i === 0 ? "🥇" : i === 1 ? "🥈" : i === 2 ? "🥉" : i + 1}</td>
        <td>${e.nickname}</td>
        <td><strong>${e.score}</strong></td>
        <td>${e.artist || "—"}</td>
        <td>${e.accuracy}%</td>
        <td>${e.date}</td>
      </tr>
    `).join("");
  }
  show($("modalLeaderboard"));
}

$("btnClearLeaderboard").addEventListener("click", () => {
  if (confirm("Tüm skorlar silinsin mi?")) {
    engine.leaderboard = [];
    engine.saveLeaderboard();
    renderLeaderboard();
  }
});

$("btnToggleSound").addEventListener("click", () => {
  const muted = synthEngine.toggleMute();
  $("iconSound").className = muted ? "fa-solid fa-volume-xmark" : "fa-solid fa-volume-high";
});

// ── Modal close buttons ───────────────────────────────────────────────────────
document.querySelectorAll("[data-close]").forEach(btn => {
  btn.addEventListener("click", () => hide($(btn.dataset.close)));
});
document.querySelectorAll(".modal").forEach(modal => {
  modal.addEventListener("click", e => { if (e.target === modal) hide(modal); });
});

// ── Init ──────────────────────────────────────────────────────────────────────
$("headerNickDisplay").textContent = engine.nickname;
showScreen("home");
