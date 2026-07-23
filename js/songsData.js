/**
 * CEG BEAT QUIZ - DATASET (MANUAL MODE)
 * 
 * Default system beats are cleared as requested.
 * All songs will be uploaded manually by the user.
 */

// Empty dataset - user will populate manually
export const CEG_SONGS = [];

// Fallback option titles for distractor multiple choices when total custom beats < 4
export const DISTRACTOR_TITLES = [
  "First Class",
  "Bu Gece",
  "Şampanya",
  "Alter Ego",
  "Yeşil",
  "Gözlerimin İçi Gülüyor",
  "Tavşan",
  "Kural Ne?",
  "Sıkılanlar Var",
  "Sonsuza Kadar",
  "Bogota",
  "DMT",
  "Sevgililer Günü",
  "Manyak Şey",
  "Şanışer vs Jagged",
  "Delüzyon",
  "Reset",
  "Son 2 Yıl"
];

export const ACHIEVEMENTS_LIST = [
  { id: "first_win", name: "İlk Beat Tahmini", desc: "Manuel yüklenen ilk beat quizini tamamla", icon: "fa-baby" },
  { id: "streak_5", name: "Ritim Ustası", desc: "5 soru üst üste doğru bil", icon: "fa-fire" },
  { id: "perfect_10", name: "Beat Efsanesi", desc: "10'da 10 tam puan yap", icon: "fa-crown" },
  { id: "hardcore_survivor", name: "Gerçek Dinleyici", desc: "Tek Hak modunda en az 3 soru bil", icon: "fa-skull" }
];
