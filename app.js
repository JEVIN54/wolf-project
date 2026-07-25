/**
 * app.js — Artist Song Quiz
 * Girişte sanatçı ismi sorulur, YouTube'dan şarkılar çekilir, oynanır.
 */

import { GameEngine } from './gameEngine.js';
import { synthEngine } from './synthEngine.js';
import { startVisualizer, stopVisualizer } from './visualizer.js';

const engine = new GameEngine();

// ── Element helpers ──────────────────────────────────────────────────────────
const $ = id => document.getElementById(id);

function show(el) {
  if (!el) return;
  if (el.classList.contains('modal')) el.classList.add('active');
  else el.classList.remove('hidden');
}
function hide(el) {
  if (!el) return;
  if (el.classList.contains('modal')) el.classList.remove('active');
  else el.classList.add('hidden');
}

// ── Screens ──────────────────────────────────────────────────────────────────
const screens = {
  home:    $('screenHome'),
  loading: $('screenLoading'),
  quiz:    $('screenQuiz'),
  results: $('screenResults'),
};

function showScreen(name) {
  Object.values(screens).forEach(s => s.classList.remove('active'));
  screens[name].classList.add('active');
}

// ── State ────────────────────────────────────────────────────────────────────
let currentMode   = 'classic';
let loadedSongs   = [];
let currentArtist = '';

// ── Home screen — mode cards ──────────────────────────────────────────────────
document.querySelectorAll('.mode-card').forEach(card => {
  card.querySelector('.mode-start-btn')?.addEventListener('click', () => {
    // CRITICAL: unlock audio context on user gesture (required for HTTPS autoplay)
    synthEngine.userGestureUnlock();
    currentMode = card.dataset.mode;
    openArtistModal();
  });
});

// ── Artist Modal ──────────────────────────────────────────────────────────────
function openArtistModal() {
  $('inputArtist').value = '';
  $('artistSearchError').textContent = '';
  show($('modalArtist'));
  setTimeout(() => $('inputArtist').focus(), 120);
}

$('inputArtist').addEventListener('keydown', e => {
  if (e.key === 'Enter') startArtistSearch();
});

$('btnSearchArtist').addEventListener('click', () => {
  // CRITICAL: unlock audio context on user gesture
  synthEngine.userGestureUnlock();
  startArtistSearch();
});

async function startArtistSearch() {
  const name = $('inputArtist').value.trim();
  if (!name) {
    $('artistSearchError').textContent = 'Lütfen bir sanatçı adı gir.';
    return;
  }

  hide($('modalArtist'));
  currentArtist = name;
  $('loadingArtistName').textContent = name;
  $('loadingStatus').textContent = "YouTube'da aranıyor...";
  $('loadingProgress').style.width = '0%';
  $('loadingSongList').innerHTML = '';
  showScreen('loading');

  try {
    const resp = await fetch(`/api/search_artist?name=${encodeURIComponent(name)}`);
    if (!resp.ok) throw new Error(`Sunucu hatası: ${resp.status}`);
    const data = await resp.json();

    if (data.error) throw new Error(data.error);
    if (!data.songs || data.songs.length < 2) {
      throw new Error(`'${name}' için yeterli şarkı bulunamadı. Farklı bir isim dene.`);
    }

    loadedSongs = data.songs;

    // Show all songs with green checkmarks immediately
    $('loadingStatus').textContent = `${loadedSongs.length} şarkı hazır! Oyun başlıyor...`;
    $('loadingProgress').style.width = '100%';
    $('loadingSongList').innerHTML = loadedSongs.map(s =>
      `<li><i class="fa-solid fa-circle-check" style="color:#22c55e"></i> ${s.title}</li>`
    ).join('');

    // Start quiz after a short delay
    setTimeout(() => startQuiz(), 1200);

  } catch (err) {
    console.error('[Artist Search]', err);
    showScreen('home');
    show($('modalArtist'));
    $('artistSearchError').textContent = err.message || 'Bir hata oluştu.';
  }
}

// ── Start Quiz ────────────────────────────────────────────────────────────────
function startQuiz() {
  if (loadedSongs.length < 2) {
    showScreen('home');
    show($('modalArtist'));
    $('artistSearchError').textContent = 'Yeterli şarkı bulunamadı. Tekrar dene.';
    return;
  }

  engine.startNewGame(currentMode, loadedSongs, currentArtist);
  $('quizPlayerNick').textContent = engine.nickname;
  $('quizArtistBadge').textContent = currentArtist;
  showScreen('quiz');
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
  $('quizQuestionCount').textContent = `${idx + 1}/${total}`;
  $('quizProgressBar').style.width = `${(idx / total) * 100}%`;
  $('quizScore').textContent = engine.score;
  $('quizStreak').textContent = `×${engine.streak + 1}`;

  // Cover art — hidden until revealed
  $('coverArt').innerHTML = `<i class="fa-solid fa-music question-mark"></i>`;
  $('questionTitle').textContent = 'Bu Şarkı Hangisi?';
  $('vinylDisc').classList.remove('spinning');

  // Options
  const options = engine.generateOptions(q);
  const grid = $('optionsGrid');
  grid.innerHTML = options.map(opt =>
    `<button class="option-btn" data-id="${opt.id}" id="opt-${opt.id.replace(/[^a-z0-9]/gi, '_')}">
       ${opt.title}
     </button>`
  ).join('');

  grid.querySelectorAll('.option-btn').forEach(btn => {
    btn.addEventListener('click', () => handleAnswer(btn.dataset.id));
  });

  // Hint reset
  hide($('hintBox'));
  $('btnUseHint').disabled = false;

  // Show PLAY button — user must tap (required for mobile/iOS autoplay policy)
  const audioSrc = `https://www.youtube.com/watch?v=${q.id}`;

  const overlayEl = $('audioStatusOverlay');
  overlayEl.innerHTML = `
    <button id="btnPlayNow" style="
      background: linear-gradient(135deg, #7c3aed, #4f46e5);
      color: #fff;
      border: none;
      border-radius: 50px;
      padding: 14px 32px;
      font-size: 1.05rem;
      font-weight: 700;
      cursor: pointer;
      display: flex;
      align-items: center;
      gap: 10px;
      box-shadow: 0 4px 24px rgba(124,58,237,0.5);
      letter-spacing: 0.5px;
    ">
      <i class="fa-solid fa-play"></i> Şarkıyı Dinle
    </button>`;
  show(overlayEl);

  $('btnPlayNow').addEventListener('click', () => {
    // Direct user gesture — iOS Safari and Android Chrome allow audio here
    synthEngine.userGestureUnlock();
    synthEngine.playCustomAudio(audioSrc, q.duration);
    hide(overlayEl);
    startVisualizer(synthEngine);
    $('vinylDisc').classList.add('spinning');

    const timerSec = currentMode === 'hardcore' ? 8 : currentMode === 'timeattack' ? 12 : 15;
    engine.startTimer(
      timerSec,
      t => {
        $('quizTimer').textContent = t;
        $('timerBox').className = 'topbar-item timer-item' + (t <= 5 ? ' danger' : t <= 8 ? ' warning' : '');
      },
      () => handleAnswer(null) // time expired → wrong
    );
  });
}


// ── Handle Answer ─────────────────────────────────────────────────────────────
let answerLocked = false;

function handleAnswer(selectedId) {
  if (answerLocked) return;
  answerLocked = true;

  const result = engine.checkAnswer(selectedId);
  engine.stopTimer();
  synthEngine.stopBeat();
  stopVisualizer();
  $('vinylDisc').classList.remove('spinning');

  // Play sound feedback
  if (result.isCorrect) synthEngine.playSuccessSound();
  else synthEngine.playWrongSound();

  // Highlight buttons
  document.querySelectorAll('.option-btn').forEach(btn => {
    btn.disabled = true;
    if (btn.dataset.id === result.correctSong.id) btn.classList.add('correct');
    else if (btn.dataset.id === selectedId && !result.isCorrect) btn.classList.add('wrong');
  });

  // Score flash
  if (result.isCorrect && result.earnedPoints > 0) {
    const el = $('quizScore');
    el.textContent = engine.score;
    el.classList.add('score-pop');
    setTimeout(() => el.classList.remove('score-pop'), 400);
  }

  // Reveal cover and song name
  $('coverArt').innerHTML = q_thumbnail(result.correctSong);
  $('questionTitle').textContent = result.isCorrect
    ? `✅ ${result.correctSong.title}`
    : `❌ ${result.correctSong.title}`;

  // Advance after 2 seconds
  setTimeout(() => {
    answerLocked = false;
    const hasNext = engine.nextQuestion();
    if (hasNext) loadQuestion();
    else endGame();
  }, 2000);
}

function q_thumbnail(song) {
  if (song.thumbnail) {
    return `<img src="${song.thumbnail}" alt="" style="width:100%;height:100%;object-fit:cover;border-radius:50%;">`;
  }
  return `<i class="fa-solid fa-music question-mark"></i>`;
}

// ── Replay ────────────────────────────────────────────────────────────────────
$('btnReplayBeat').addEventListener('click', () => {
  const q = engine.getCurrentQuestion();
  if (!q || answerLocked) return;
  synthEngine.userGestureUnlock();
  synthEngine.playCustomAudio(`https://www.youtube.com/watch?v=${q.id}`, q.duration);
});


// ── Hint ──────────────────────────────────────────────────────────────────────
$('btnUseHint').addEventListener('click', () => {
  if (engine.useHint()) {
    const q = engine.getCurrentQuestion();
    if (q) {
      $('hintText').textContent = q.title[0] + q.title.slice(1).replace(/[a-zA-ZığüşöçĞÜŞÖÇİ]/g, '•');
      show($('hintBox'));
      $('btnUseHint').disabled = true;
      $('quizScore').textContent = engine.score;
    }
  }
});

// ── Quit ──────────────────────────────────────────────────────────────────────
$('btnQuitQuiz').addEventListener('click', () => {
  if (confirm('Quizi bırakmak istiyor musun?')) endGame();
});

// ── End Game ──────────────────────────────────────────────────────────────────
function endGame() {
  engine.stopTimer();
  synthEngine.stopBeat();
  stopVisualizer();

  engine.addLeaderboardRecord();

  $('finalScore').textContent  = engine.score;
  $('resCorrect').textContent  = `${engine.correctCount}/${engine.questions.length}`;
  $('resMaxStreak').textContent = engine.maxStreak;
  $('resAccuracy').textContent = Math.round((engine.correctCount / Math.max(1, engine.questions.length)) * 100) + '%';
  $('resArtistName').textContent = currentArtist;

  const pct = engine.correctCount / Math.max(1, engine.questions.length);
  let badge = 'TAMAMLANDI!';
  if (pct === 1) badge = '🔥 MÜKEMMEL!';
  else if (pct >= 0.8) badge = '🏆 HARİKA!';
  else if (pct >= 0.5) badge = '👏 İYİ İŞ!';
  $('resultsBadge').textContent = badge;

  showScreen('results');
}

// ── Results buttons ───────────────────────────────────────────────────────────
$('btnPlayAgain').addEventListener('click', () => {
  engine.startNewGame(currentMode, loadedSongs, currentArtist);
  showScreen('quiz');
  loadQuestion();
});

$('btnChangeArtist').addEventListener('click', () => {
  loadedSongs = [];
  showScreen('home');
  openArtistModal();
});

$('btnBackToHome').addEventListener('click', () => {
  loadedSongs = [];
  showScreen('home');
});

// ── Header buttons ────────────────────────────────────────────────────────────
$('btnChangeNick').addEventListener('click', () => {
  show($('modalNickname'));
  $('inputNickname').value = engine.nickname;
  $('headerNickDisplay').textContent = engine.nickname;
});

$('btnConfirmNick').addEventListener('click', () => {
  const v = $('inputNickname').value.trim();
  if (!v) { $('inputNickname').focus(); return; }
  engine.saveNickname(v);
  $('headerNickDisplay').textContent = engine.nickname;
  hide($('modalNickname'));
});

$('inputNickname').addEventListener('keydown', e => {
  if (e.key === 'Enter') $('btnConfirmNick').click();
});

$('btnLeaderboard').addEventListener('click', () => renderLeaderboard());

function renderLeaderboard() {
  const tbody = $('leaderboardTbody');
  const lb = engine.leaderboard;
  if (!lb.length) {
    tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;padding:20px;color:var(--text-3)">Henüz skor yok.</td></tr>`;
  } else {
    tbody.innerHTML = lb.map((e, i) => `
      <tr class="${i === 0 ? 'top-1' : i === 1 ? 'top-2' : i === 2 ? 'top-3' : ''}">
        <td>${i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : i + 1}</td>
        <td>${e.nickname}</td>
        <td><strong>${e.score}</strong></td>
        <td>${e.artist || '—'}</td>
        <td>${e.accuracy}%</td>
        <td>${e.date}</td>
      </tr>
    `).join('');
  }
  show($('modalLeaderboard'));
}

$('btnClearLeaderboard').addEventListener('click', () => {
  if (confirm('Tüm skorlar silinsin mi?')) {
    engine.leaderboard = [];
    engine.saveLeaderboard();
    renderLeaderboard();
  }
});

$('btnToggleSound').addEventListener('click', () => {
  const muted = synthEngine.toggleMute();
  $('iconSound').className = muted ? 'fa-solid fa-volume-xmark' : 'fa-solid fa-volume-high';
});

// ── Modal close buttons ───────────────────────────────────────────────────────
document.querySelectorAll('[data-close]').forEach(btn => {
  btn.addEventListener('click', () => hide($(btn.dataset.close)));
});
document.querySelectorAll('.modal').forEach(modal => {
  modal.addEventListener('click', e => { if (e.target === modal) hide(modal); });
});

// ── Init ──────────────────────────────────────────────────────────────────────
$('headerNickDisplay').textContent = engine.nickname;
showScreen('home');
