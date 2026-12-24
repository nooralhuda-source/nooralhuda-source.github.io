// Noor Al Huda — Shared Site Shell & 5-Ayah Streak Engine
// Drop into ANY page with:
//   <link rel="stylesheet" href="css/noor-shell.css">
//   <script src="js/noor-shell.js" data-shell-auto="true" defer></script>
// (Adjust relative paths as needed, e.g. "../css/noor-shell.css".)
//
// On pages that already have header/sheet/tab-bar markup (like index.html),
// omit data-shell-auto="true" — the script hydrates the existing chrome directly.
// Always exposes window.NoorStreaks for 5-ayah daily streak tracking.

(function () {
  'use strict';

  // ═══════════════════════════════════════════════════════════════
  // 1. RESOLVE SITE ROOT PREFIX
  // ═══════════════════════════════════════════════════════════════
  function detectRootPrefix() {
    const scriptEl = document.currentScript ||
      document.querySelector('script[src*="noor-shell.js"]');
    if (scriptEl) {
      if (scriptEl.hasAttribute('data-root')) return scriptEl.getAttribute('data-root') || '';
      const raw = scriptEl.getAttribute('src') || '';
      const idx = raw.indexOf('js/noor-shell.js');
      if (idx > 0) return raw.slice(0, idx);
      if (idx === 0) return '';
    }
    return '';
  }

  const ROOT = detectRootPrefix();
  const autoMount = Boolean(
    (document.currentScript && document.currentScript.getAttribute('data-shell-auto') === 'true') ||
    (document.querySelector('script[src*="noor-shell.js"][data-shell-auto="true"]'))
  );
  const autoFooter = Boolean(
    (document.currentScript && document.currentScript.getAttribute('data-shell-footer') === 'true') ||
    (document.querySelector('script[src*="noor-shell.js"][data-shell-footer="true"]'))
  );

  // ═══════════════════════════════════════════════════════════════
  // 2. SURAH NAMES & 5-AYAH DAILY STREAK ENGINE (window.NoorStreaks)
  // ═══════════════════════════════════════════════════════════════
  const STREAK_KEY = 'nooralhuda_streaks_v1';
  const DAILY_GOAL = 5;

  const SURAH_NAMES = [
    'Al-Fatihah','Al-Baqarah','Aal-e-Imran','An-Nisa','Al-Maidah','Al-Anam',
    'Al-Araf','Al-Anfal','At-Tawbah','Yunus','Hud','Yusuf','Ar-Rad','Ibrahim',
    'Al-Hijr','An-Nahl','Al-Isra','Al-Kahf','Maryam','Ta-Ha','Al-Anbiya',
    'Al-Hajj','Al-Muminun','An-Nur','Al-Furqan','Ash-Shuara','An-Naml',
    'Al-Qasas','Al-Ankabut','Ar-Rum','Luqman','As-Sajdah','Al-Ahzab','Saba',
    'Fatir','Yasin','As-Saffat','Sad','Az-Zumar','Ghafir','Fussilat',
    'Ash-Shura','Az-Zukhruf','Ad-Dukhan','Al-Jathiyah','Al-Ahqaf','Muhammad',
    'Al-Fath','Al-Hujurat','Qaf','Adh-Dhariyat','At-Tur','An-Najm','Al-Qamar',
    'Ar-Rahman','Al-Waqiah','Al-Hadid','Al-Mujadila','Al-Hashr','Al-Mumtahanah',
    'As-Saff','Al-Jumuah','Al-Munafiqun','At-Taghabun','At-Talaq','At-Tahrim',
    'Al-Mulk','Al-Qalam','Al-Haqqah','Al-Maarij','Nuh','Al-Jinn','Al-Muzzammil',
    'Al-Muddaththir','Al-Qiyamah','Al-Insan','Al-Mursalat','An-Naba','An-Naziat',
    'Abasa','At-Takwir','Al-Infitar','Al-Mutaffifin','Al-Inshiqaq','Al-Buruj',
    'At-Tariq','Al-Ala','Al-Ghashiyah','Al-Fajr','Al-Balad','Ash-Shams','Al-Layl',
    'Ad-Duha','Ash-Sharh','At-Tin','Al-Alaq','Al-Qadr','Al-Bayyinah',
    'Az-Zalzalah','Al-Adiyat','Al-Qariah','At-Takathur','Al-Asr','Al-Humazah',
    'Al-Fil','Quraysh','Al-Maun','Al-Kawthar','Al-Kafirun','An-Nasr','Al-Masad',
    'Al-Ikhlas','Al-Falaq','An-Nas'
  ];

  function safeGet(k) {
    try { return localStorage.getItem(k); } catch (_) { return null; }
  }
  function safeSet(k, v) {
    try { localStorage.setItem(k, v); } catch (_) {}
  }
  function parseJSON(raw) {
    try { return raw ? JSON.parse(raw) : null; } catch (_) { return null; }
  }

  function toDateKey(d) {
    const dt = d || new Date();
    const y = dt.getFullYear();
    const m = String(dt.getMonth() + 1).padStart(2, '0');
    const day = String(dt.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + day;
  }

  function dayDiff(fromKey, toKey) {
    if (!fromKey || !toKey) return Infinity;
    const a = fromKey.split('-').map(Number);
    const b = toKey.split('-').map(Number);
    const da = Date.UTC(a[0], a[1] - 1, a[2]);
    const db = Date.UTC(b[0], b[1] - 1, b[2]);
    return Math.round((db - da) / 86400000);
  }

  function getMondayKey(d) {
    const dt = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    const offset = (dt.getDay() + 6) % 7; // Mon=0..Sun=6
    dt.setDate(dt.getDate() - offset);
    return toDateKey(dt);
  }

  function getDayName(d) {
    return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][(d || new Date()).getDay()];
  }

  function emptyWeek() {
    return { Mon: false, Tue: false, Wed: false, Thu: false, Fri: false, Sat: false, Sun: false };
  }

  function normalizeStreakData(raw) {
    const now = new Date();
    const today = toDateKey(now);
    const weekStart = getMondayKey(now);

    const d = raw && typeof raw === 'object' ? raw : {};
    const state = {
      version: 2,
      dailyGoal: DAILY_GOAL,
      todayKey: typeof d.todayKey === 'string' ? d.todayKey : today,
      todayAyahs: Array.isArray(d.todayAyahs) ? d.todayAyahs.slice(0, 200) : [],
      streak: Math.max(0, Number(d.streak != null ? d.streak : (d.overall || 0)) || 0),
      bestStreak: Math.max(0, Number(d.bestStreak || 0) || 0),
      reading: Math.max(0, Number(d.reading || 0) || 0),
      learning: Math.max(0, Number(d.learning || 0) || 0),
      lastCompletedDate: typeof d.lastCompletedDate === 'string' ? d.lastCompletedDate : '',
      weekStart: typeof d.weekStart === 'string' ? d.weekStart : weekStart,
      weekActivity: (d.weekActivity && typeof d.weekActivity === 'object') ? Object.assign(emptyWeek(), d.weekActivity) : emptyWeek()
    };

    // New calendar day: clear daily ayah counter
    if (state.todayKey !== today) {
      state.todayKey = today;
      state.todayAyahs = [];
    }
    // New week (Monday): reset week dots
    if (state.weekStart !== weekStart) {
      state.weekStart = weekStart;
      state.weekActivity = emptyWeek();
    }
    // Missed more than 1 full calendar day since last 5-ayah completion: reset active streak
    if (state.lastCompletedDate) {
      const gap = dayDiff(state.lastCompletedDate, today);
      if (gap > 1) {
        state.streak = 0;
        state.reading = 0;
      }
    }

    state.bestStreak = Math.max(state.bestStreak, state.streak);
    return state;
  }

  function loadStreakState() {
    return normalizeStreakData(parseJSON(safeGet(STREAK_KEY)));
  }

  function saveStreakState(state) {
    safeSet(STREAK_KEY, JSON.stringify(state));
  }

  function getPublicState() {
    const s = loadStreakState();
    const todayCount = s.todayAyahs.length;
    return {
      dailyGoal: DAILY_GOAL,
      todayKey: s.todayKey,
      todayCount,
      remaining: Math.max(0, DAILY_GOAL - todayCount),
      completedToday: todayCount >= DAILY_GOAL,
      streak: s.streak,
      bestStreak: s.bestStreak,
      reading: s.reading,
      learning: s.learning,
      weekActivity: s.weekActivity,
      lastCompletedDate: s.lastCompletedDate
    };
  }

  function recordAyah(surah, ayah) {
    const sNum = parseInt(surah, 10);
    const aNum = parseInt(ayah, 10);
    if (!sNum || !aNum || sNum < 1 || sNum > 114 || aNum < 1) {
      return { state: getPublicState(), justCompletedGoal: false, countChanged: false };
    }

    const state = loadStreakState();
    const key = sNum + ':' + aNum;
    const prevCount = state.todayAyahs.length;
    let countChanged = false;
    let justCompletedGoal = false;

    if (!state.todayAyahs.includes(key)) {
      state.todayAyahs.push(key);
      countChanged = true;
    }

    const newCount = state.todayAyahs.length;
    const today = state.todayKey;

    if (newCount >= DAILY_GOAL && state.lastCompletedDate !== today) {
      const gap = dayDiff(state.lastCompletedDate, today);
      if (gap === 1) {
        state.streak += 1;
        state.reading += 1;
      } else {
        state.streak = 1;
        state.reading = 1;
      }
      state.lastCompletedDate = today;
      state.bestStreak = Math.max(state.bestStreak, state.streak);
      state.weekActivity[getDayName(new Date())] = true;
      justCompletedGoal = prevCount < DAILY_GOAL;
    }

    saveStreakState(state);
    const publicState = getPublicState();
    if (countChanged || justCompletedGoal) {
      try {
        window.dispatchEvent(new CustomEvent('noor:streak-updated', { detail: publicState }));
      } catch (_) {}
    }
    return { state: publicState, justCompletedGoal, countChanged };
  }

  window.NoorStreaks = {
    GOAL: DAILY_GOAL,
    SURAH_NAMES,
    getState: getPublicState,
    recordAyah,
    surahName(id) {
      const n = parseInt(id, 10);
      return (n >= 1 && n <= 114) ? SURAH_NAMES[n - 1] : ('Surah ' + n);
    }
  };

  // Backwards compatibility for any page calling window.NoorHome.markTodayActivity
  window.NoorHome = Object.assign(window.NoorHome || {}, {
    markTodayActivity() {
      const s = loadStreakState();
      s.learning = (s.learning || 0) + 1;
      saveStreakState(s);
    }
  });

  // ═══════════════════════════════════════════════════════════════
  // 3. SHARED SHELL MARKUP (for pages with data-shell-auto="true")
  // ═══════════════════════════════════════════════════════════════
  const ICONS = {
    search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>',
    close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>',
    chevron: '<svg class="sheet-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>',
    home: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V20a1 1 0 0 0 1 1h4.5v-6h3v6H18a1 1 0 0 0 1-1V9.5"/></svg>',
    quran: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>',
    hadith: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H19a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1H6.5a1 1 0 0 1 0-5H20"/><path d="M8 7h8M8 11h6"/></svg>',
    duas: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>',
    // Calm compass / beacon icon for Ask Noor AI (no cliché sparkle)
    beacon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/><path d="M8 9h8M8 13h5"/></svg>',
    tafsir: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/></svg>',
    bookmark: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg>',
    resources: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg>',
    quiz: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 0 1 5 .4c0 1.6-2.5 2-2.5 3.6"/><circle cx="12" cy="17" r=".6" fill="currentColor"/></svg>'
  };

  function u(rel) { return ROOT + rel; }

  function buildShellHTML() {
    return `
      <header class="site-header" id="siteHeader">
        <div class="nav-wrap">
          <a class="brand" href="${u('index.html')}" aria-label="Noor Al Huda home">
            <span class="brand-name">Noor Al Huda</span>
          </a>
          <nav class="main-nav" aria-label="Primary navigation">
            <a href="${u('quran/index.html')}" data-nav="quran">Quran</a>
            <a href="${u('hadiths-home.html')}" data-nav="hadith">Hadiths</a>
            <a href="${u('duas.html')}" data-nav="duas">Duas</a>
            <a href="${u('ai.html')}" data-nav="ai">Ask AI</a>
          </nav>
          <div class="nav-actions">
            <button type="button" class="icon-btn search-btn" id="openSearchBtn" aria-label="Search the site" aria-expanded="false" aria-controls="searchPanel">${ICONS.search}</button>
            <a class="btn btn-primary btn-signin" href="${u('login.html')}">Sign in</a>
            <button type="button" class="hamburger" id="hamburger" aria-label="Open menu" aria-expanded="false" aria-controls="mobileMenu"><span></span><span></span></button>
          </div>
        </div>
      </header>
      <div class="overlay-scrim" id="overlayScrim" aria-hidden="true"></div>
      <div class="search-panel" id="searchPanel" role="dialog" aria-modal="true" aria-label="Search Noor Al Huda" aria-hidden="true">
        <div class="search-panel-inner">
          <form class="search-form" id="siteSearchForm" role="search">
            <div class="search-input-row">
              <div class="search-input-wrap">
                <svg class="search-input-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
                <input id="siteSearchInput" class="search-input" type="search" placeholder="Search Quran, hadith, duas, tafsir..." autocomplete="off" enterkeyhint="search">
                <button type="button" class="search-clear" id="clearSearchBtn" aria-label="Clear search" hidden>${ICONS.close}</button>
              </div>
              <button type="button" class="search-close" id="closeSearchBtn">Cancel</button>
            </div>
          </form>
          <div class="search-suggestions" aria-label="Quick links">
            <span class="search-suggestions-label" id="searchSuggestionsLabel">Quick links</span>
            <div class="search-suggestion-links" id="searchSuggestionList">
              <a href="${u('quran/index.html')}" data-keywords="quran read surah ayah juz recitation mushaf"><span class="sug-title">Open Quran</span><span class="sug-meta">Read &amp; listen</span></a>
              <a href="${u('tafsir/index.html')}" data-keywords="tafsir commentary explanation meaning verses"><span class="sug-title">Tafsir</span><span class="sug-meta">Verse commentary</span></a>
              <a href="${u('quran/bookmarks.html')}" data-keywords="bookmarks saved ayahs verses reflections"><span class="sug-title">Saved Ayahs</span><span class="sug-meta">Bookmarks</span></a>
              <a href="${u('hadiths-home.html')}" data-keywords="hadith narrations kafi ahlulbayt books collections"><span class="sug-title">Hadith Collections</span><span class="sug-meta">al-Kafi &amp; more</span></a>
              <a href="${u('duas.html')}" data-keywords="duas supplications prayers kumayl ziyarat"><span class="sug-title">Duas &amp; Supplications</span><span class="sug-meta">Daily prayers</span></a>
              <a href="${u('ai.html')}" data-keywords="ai ask question manarat noor chat help"><span class="sug-title">Ask Noor AI</span><span class="sug-meta">Shia-grounded answers</span></a>
              <a href="${u('resources.html')}" data-keywords="resources library guides tools"><span class="sug-title">Resources</span><span class="sug-meta">Library &amp; tools</span></a>
              <a href="${u('quiz.html')}" data-keywords="quiz test islamic knowledge learn"><span class="sug-title">Islamic Quiz</span><span class="sug-meta">Test your knowledge</span></a>
              <a href="${u('learn.html')}" data-keywords="learn tajweed arabic guides study"><span class="sug-title">Learn More</span><span class="sug-meta">Study guides</span></a>
              <a href="${u('contact.html')}" data-keywords="contact support feedback email"><span class="sug-title">Contact</span><span class="sug-meta">Get in touch</span></a>
            </div>
            <p class="search-empty" id="searchEmpty" hidden>No matching pages. Press Enter to browse Resources.</p>
          </div>
        </div>
      </div>
      <aside class="mobile-menu" id="mobileMenu" role="dialog" aria-modal="true" aria-label="Menu" aria-hidden="true">
        <div class="sheet-grab-area" id="sheetGrabArea"><span class="sheet-handle" aria-hidden="true"></span></div>
        <div class="sheet-header">
          <span class="sheet-title">Explore Noor Al Huda</span>
          <button type="button" class="sheet-close-btn" id="closeMobileMenuBtn" aria-label="Close menu">${ICONS.close}</button>
        </div>
        <div class="sheet-scroll">
          <button type="button" class="mobile-search" id="mobileSearchBtn" aria-label="Search the site">${ICONS.search}<span>Search Quran, hadith, duas...</span></button>
          <nav class="mobile-nav-links" aria-label="Mobile navigation">
            <a href="${u('quran/index.html')}"><span class="sheet-link-icon">${ICONS.quran}</span><span>Quran</span>${ICONS.chevron}</a>
            <a href="${u('tafsir/index.html')}"><span class="sheet-link-icon">${ICONS.tafsir}</span><span>Tafsir</span>${ICONS.chevron}</a>
            <a href="${u('quran/bookmarks.html')}"><span class="sheet-link-icon">${ICONS.bookmark}</span><span>Saved Ayahs</span>${ICONS.chevron}</a>
            <a href="${u('hadiths-home.html')}"><span class="sheet-link-icon">${ICONS.hadith}</span><span>Hadith Collections</span>${ICONS.chevron}</a>
            <a href="${u('duas.html')}"><span class="sheet-link-icon">${ICONS.duas}</span><span>Duas &amp; Prayers</span>${ICONS.chevron}</a>
            <a href="${u('ai.html')}"><span class="sheet-link-icon">${ICONS.beacon}</span><span>Ask Noor AI</span>${ICONS.chevron}</a>
            <a href="${u('resources.html')}"><span class="sheet-link-icon">${ICONS.resources}</span><span>Resources</span>${ICONS.chevron}</a>
            <a href="${u('quiz.html')}"><span class="sheet-link-icon">${ICONS.quiz}</span><span>Islamic Quiz</span>${ICONS.chevron}</a>
          </nav>
          <div class="mobile-nav-actions"><a class="btn btn-primary btn-block" href="${u('login.html')}">Sign in</a></div>
        </div>
      </aside>
    `;
  }

  function buildTabBarHTML() {
    return `
      <nav class="mobile-tab-bar" aria-label="Quick navigation">
        <a class="tab-item" href="${u('index.html')}" data-nav="home">${ICONS.home}<span>Home</span></a>
        <a class="tab-item" href="${u('quran/index.html')}" data-nav="quran">${ICONS.quran}<span>Quran</span></a>
        <a class="tab-item" href="${u('hadiths-home.html')}" data-nav="hadith">${ICONS.hadith}<span>Hadiths</span></a>
        <a class="tab-item" href="${u('duas.html')}" data-nav="duas">${ICONS.duas}<span>Duas</span></a>
        <a class="tab-item" href="${u('ai.html')}" data-nav="ai">${ICONS.beacon}<span>Ask AI</span></a>
      </nav>
    `;
  }

  function buildFooterHTML() {
    return `
      <footer class="site-footer">
        <div class="container">
          <div class="footer-grid">
            <div class="footer-brand">
              <p class="footer-brand-name">Noor Al Huda</p>
              <p class="footer-tagline">Your Quran. Your Journey. Your Guidance.</p>
              <p class="footer-about">A calm Quran platform for reading, understanding, memorisation and reflection, grounded in trusted Shia scholarship.</p>
            </div>
            <div class="footer-col">
              <p class="footer-col-title">Quran</p>
              <ul class="footer-links">
                <li><a href="${u('quran/index.html')}">Read Quran</a></li>
                <li><a href="${u('quran/home.html')}">Quran Home</a></li>
                <li><a href="${u('quran/bookmarks.html')}">Bookmarks</a></li>
                <li><a href="${u('tafsir/index.html')}">Tafsir</a></li>
              </ul>
            </div>
            <div class="footer-col">
              <p class="footer-col-title">Learn &amp; Ask</p>
              <ul class="footer-links">
                <li><a href="${u('ai.html')}">Ask Noor AI</a></li>
                <li><a href="${u('learn.html')}">Learn more</a></li>
                <li><a href="${u('quiz.html')}">Islamic Quiz</a></li>
              </ul>
            </div>
            <div class="footer-col">
              <p class="footer-col-title">Resources</p>
              <ul class="footer-links">
                <li><a href="${u('hadiths-home.html')}">Hadith Collections</a></li>
                <li><a href="${u('duas.html')}">Duas &amp; Supplications</a></li>
                <li><a href="${u('resources.html')}">Resources</a></li>
              </ul>
            </div>
            <div class="footer-col">
              <p class="footer-col-title">About</p>
              <ul class="footer-links">
                <li><a href="${u('contact.html')}">Contact</a></li>
                <li><a href="${u('login.html')}">Sign in</a></li>
                <li><a href="https://github.com/nooralhuda-source" target="_blank" rel="noopener">GitHub</a></li>
              </ul>
            </div>
          </div>
          <div class="footer-bottom">
            <p>&copy; 2026 Noor Al Huda. Guidance through the Ahlul Bayt (a.s.).</p>
            <div class="footer-bottom-links">
              <a href="${u('resources.html')}">Resources</a>
              <a href="${u('contact.html')}">Contact</a>
              <a href="https://github.com/nooralhuda-source" target="_blank" rel="noopener">GitHub</a>
            </div>
          </div>
        </div>
      </footer>
    `;
  }

  function detectActiveNav() {
    const p = (location.pathname || '').toLowerCase();
    if (/\/quran\//.test(p) || p.endsWith('quran.html') || p.endsWith('surah.html')) return 'quran';
    if (/hadith|kafi|faqih|uyun|nahj|tawhid|khisal|al-amali|kamal|kamil|thawab|ghaybah|duafa|mujam|zuhd|wasail|fadail|sifat|akhbar|momin|huquq/.test(p)) return 'hadith';
    if (/dua|ziyarat|munajat/.test(p)) return 'duas';
    if (/\/ai(\.html)?$|shiagpt|shia-ai/.test(p)) return 'ai';
    if (p === '/' || p.endsWith('/index.html') || p.endsWith('/')) return 'home';
    return '';
  }

  function markActiveNav() {
    const active = detectActiveNav();
    if (!active) return;
    document.querySelectorAll('.main-nav a[data-nav], .mobile-tab-bar a[data-nav]').forEach((a) => {
      const match = a.getAttribute('data-nav') === active;
      a.classList.toggle('active', match);
      if (match) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    });
  }

  // ═══════════════════════════════════════════════════════════════
  // 4. INTERACTIONS: SCROLL-EDGE, SEARCH OVERLAY, SPRING BOTTOM SHEET
  // ═══════════════════════════════════════════════════════════════
  function wireShellInteractions() {
    const siteHeader = document.getElementById('siteHeader');
    if (siteHeader) {
      let headerRaf = false;
      function updateHeaderEdge() {
        headerRaf = false;
        siteHeader.classList.toggle('scrolled', window.scrollY > 12);
      }
      window.addEventListener('scroll', () => {
        if (headerRaf) return;
        headerRaf = true;
        requestAnimationFrame(updateHeaderEdge);
      }, { passive: true });
      updateHeaderEdge();
    }

    const overlayScrim = document.getElementById('overlayScrim');
    const openSearchBtn = document.getElementById('openSearchBtn');
    const mobileSearchBtn = document.getElementById('mobileSearchBtn');
    const closeSearchBtn = document.getElementById('closeSearchBtn');
    const clearSearchBtn = document.getElementById('clearSearchBtn');
    const searchPanel = document.getElementById('searchPanel');
    const searchInput = document.getElementById('siteSearchInput');
    const searchSuggestionList = document.getElementById('searchSuggestionList');
    const searchSuggestionsLabel = document.getElementById('searchSuggestionsLabel');
    const searchEmpty = document.getElementById('searchEmpty');

    const hamburger = document.getElementById('hamburger');
    const mobileMenu = document.getElementById('mobileMenu');
    const closeMobileMenuBtn = document.getElementById('closeMobileMenuBtn');
    const sheetGrabArea = document.getElementById('sheetGrabArea');

    const reducedMotion = () =>
      window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    function syncBodyLock() {
      const anyOpen =
        (searchPanel && searchPanel.classList.contains('open')) ||
        (mobileMenu && mobileMenu.classList.contains('open'));
      document.body.classList.toggle('overlay-open', Boolean(anyOpen));
      if (overlayScrim) {
        overlayScrim.classList.toggle('open', Boolean(anyOpen));
        overlayScrim.setAttribute('aria-hidden', anyOpen ? 'false' : 'true');
      }
    }

    // Search Overlay
    function filterSearchLinks() {
      if (!searchSuggestionList || !searchInput) return;
      const q = searchInput.value.trim().toLowerCase();
      if (clearSearchBtn) clearSearchBtn.hidden = !q;

      const links = Array.from(searchSuggestionList.querySelectorAll('a'));
      let matches = 0;
      links.forEach((a) => {
        const text = (a.textContent + ' ' + (a.getAttribute('data-keywords') || '')).toLowerCase();
        const show = !q || text.includes(q);
        a.hidden = !show;
        if (show) matches++;
      });
      if (searchSuggestionsLabel) {
        searchSuggestionsLabel.textContent = q ? ('Matches (' + matches + ')') : 'Quick links';
      }
      if (searchEmpty) searchEmpty.hidden = matches > 0;
    }

    function openSearch() {
      if (!searchPanel) return;
      closeMobileMenu(true);
      searchPanel.classList.add('open');
      searchPanel.setAttribute('aria-hidden', 'false');
      if (openSearchBtn) openSearchBtn.setAttribute('aria-expanded', 'true');
      syncBodyLock();
      filterSearchLinks();
      setTimeout(() => { if (searchInput) searchInput.focus(); }, 60);
    }

    function closeSearch() {
      if (!searchPanel) return;
      searchPanel.classList.remove('open');
      searchPanel.setAttribute('aria-hidden', 'true');
      if (openSearchBtn) openSearchBtn.setAttribute('aria-expanded', 'false');
      syncBodyLock();
    }

    if (openSearchBtn) openSearchBtn.addEventListener('click', () => {
      if (searchPanel && searchPanel.classList.contains('open')) closeSearch();
      else openSearch();
    });
    if (mobileSearchBtn) mobileSearchBtn.addEventListener('click', openSearch);
    if (closeSearchBtn) closeSearchBtn.addEventListener('click', closeSearch);
    if (clearSearchBtn) clearSearchBtn.addEventListener('click', () => {
      if (searchInput) {
        searchInput.value = '';
        filterSearchLinks();
        searchInput.focus();
      }
    });
    if (searchInput) searchInput.addEventListener('input', filterSearchLinks);

    const siteSearchForm = document.getElementById('siteSearchForm');
    if (siteSearchForm) {
      siteSearchForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const q = searchInput ? searchInput.value.trim().toLowerCase() : '';
        if (!q) return;
        let dest = u('resources.html');
        if (q.includes('quran') || q.includes('surah') || q.includes('ayah') || q.includes('read') || q.includes('juz')) dest = u('quran/index.html');
        else if (q.includes('tafsir') || q.includes('commentary')) dest = u('tafsir/index.html');
        else if (q.includes('hadith') || q.includes('narration') || q.includes('kafi')) dest = u('hadiths-home.html');
        else if (q.includes('dua') || q.includes('supplication') || q.includes('kumayl')) dest = u('duas.html');
        else if (q.includes('ai') || q.includes('ask') || q.includes('manarat') || q.includes('question')) dest = u('ai.html');
        else if (q.includes('learn') || q.includes('tajweed') || q.includes('arabic')) dest = u('learn.html');
        else if (q.includes('bookmark') || q.includes('saved')) dest = u('quran/bookmarks.html');
        else if (q.includes('quiz')) dest = u('quiz.html');
        else if (q.includes('contact')) dest = u('contact.html');
        else if (q.includes('about')) dest = u('aboutus.html');
        else if (q.includes('login') || q.includes('sign in')) dest = u('login.html');
        window.location.href = dest;
      });
    }

    // Draggable Spring Bottom Sheet
    let sheetY = 0;
    let sheetVel = 0;
    let sheetRaf = null;
    let sheetDragging = false;
    let sheetGrabStartY = 0;
    let sheetGrabStartOffset = 0;
    let sheetSamples = [];

    function getSheetHeight() {
      return mobileMenu ? Math.max(mobileMenu.offsetHeight, 360) : 500;
    }
    function applySheetY(y) {
      if (!mobileMenu) return;
      sheetY = y;
      mobileMenu.style.transform = 'translate3d(0, ' + y.toFixed(2) + 'px, 0)';
    }
    function stopSheetSpring() {
      if (sheetRaf != null) { cancelAnimationFrame(sheetRaf); sheetRaf = null; }
    }
    function project(vel, decel = 0.992) {
      return (vel / 1000) * decel / (1 - decel);
    }
    function rubberband(overshoot, dim, c = 0.55) {
      return (overshoot * dim * c) / (dim + c * Math.abs(overshoot));
    }
    function animateSheetTo(targetY, initialVel = 0, onDone) {
      stopSheetSpring();
      if (!mobileMenu) return;
      if (reducedMotion()) {
        applySheetY(targetY);
        if (onDone) onDone();
        return;
      }
      const response = 0.34;
      const damping = 1.0;
      const stiffness = Math.pow((2 * Math.PI) / response, 2);
      const friction = (4 * Math.PI * damping) / response;
      let vel = initialVel;
      let lastTime = performance.now();
      function step(now) {
        const dt = Math.min(0.032, Math.max(0.001, (now - lastTime) / 1000));
        lastTime = now;
        const acc = -stiffness * (sheetY - targetY) - friction * vel;
        vel += acc * dt;
        const nextY = sheetY + vel * dt;
        sheetVel = vel;
        applySheetY(nextY);
        if (Math.abs(nextY - targetY) < 0.6 && Math.abs(vel) < 6) {
          sheetVel = 0;
          applySheetY(targetY);
          sheetRaf = null;
          if (onDone) onDone();
          return;
        }
        sheetRaf = requestAnimationFrame(step);
      }
      sheetRaf = requestAnimationFrame(step);
    }

    function openMobileMenu() {
      if (!mobileMenu || !hamburger) return;
      closeSearch();
      if (!mobileMenu.classList.contains('open')) applySheetY(getSheetHeight());
      mobileMenu.classList.add('open');
      mobileMenu.setAttribute('aria-hidden', 'false');
      hamburger.setAttribute('aria-expanded', 'true');
      hamburger.setAttribute('aria-label', 'Close menu');
      syncBodyLock();
      animateSheetTo(0, sheetVel);
    }

    function closeMobileMenu(immediate) {
      if (!mobileMenu || !hamburger) return;
      if (!mobileMenu.classList.contains('open') && sheetY >= getSheetHeight() - 1) return;
      hamburger.setAttribute('aria-expanded', 'false');
      hamburger.setAttribute('aria-label', 'Open menu');
      mobileMenu.setAttribute('aria-hidden', 'true');
      const h = getSheetHeight();
      if (immediate || reducedMotion()) {
        stopSheetSpring();
        mobileMenu.classList.remove('open');
        applySheetY(h);
        syncBodyLock();
        return;
      }
      animateSheetTo(h, sheetVel, () => {
        mobileMenu.classList.remove('open');
        syncBodyLock();
      });
      if (overlayScrim && !(searchPanel && searchPanel.classList.contains('open'))) {
        overlayScrim.classList.remove('open');
        overlayScrim.setAttribute('aria-hidden', 'true');
      }
      document.body.classList.remove('overlay-open');
    }

    if (sheetGrabArea && mobileMenu) {
      sheetGrabArea.addEventListener('pointerdown', (e) => {
        if (!mobileMenu.classList.contains('open')) return;
        stopSheetSpring();
        sheetDragging = true;
        sheetGrabStartY = e.clientY;
        sheetGrabStartOffset = sheetY;
        sheetSamples = [{ y: e.clientY, t: performance.now() }];
        try { sheetGrabArea.setPointerCapture(e.pointerId); } catch (_) {}
      });
      sheetGrabArea.addEventListener('pointermove', (e) => {
        if (!sheetDragging) return;
        const rawY = sheetGrabStartOffset + (e.clientY - sheetGrabStartY);
        const h = getSheetHeight();
        applySheetY(rawY < 0 ? -rubberband(rawY, h * 0.4) : rawY);
        sheetSamples.push({ y: e.clientY, t: performance.now() });
        if (sheetSamples.length > 6) sheetSamples.shift();
      });
      function endSheetDrag() {
        if (!sheetDragging) return;
        sheetDragging = false;
        let velocity = 0;
        if (sheetSamples.length >= 2) {
          const first = sheetSamples[0];
          const last = sheetSamples[sheetSamples.length - 1];
          const dt = (last.t - first.t) / 1000;
          if (dt > 0.005) velocity = (last.y - first.y) / dt;
        }
        sheetVel = velocity;
        if (sheetY + project(velocity, 0.992) > getSheetHeight() * 0.34) closeMobileMenu();
        else animateSheetTo(0, velocity);
      }
      sheetGrabArea.addEventListener('pointerup', endSheetDrag);
      sheetGrabArea.addEventListener('pointercancel', endSheetDrag);
    }

    if (hamburger) hamburger.addEventListener('click', (e) => {
      e.stopPropagation();
      if (mobileMenu && mobileMenu.classList.contains('open')) closeMobileMenu();
      else openMobileMenu();
    });
    if (closeMobileMenuBtn) closeMobileMenuBtn.addEventListener('click', () => closeMobileMenu());
    if (overlayScrim) overlayScrim.addEventListener('click', () => { closeSearch(); closeMobileMenu(); });
    if (mobileMenu) mobileMenu.querySelectorAll('a').forEach((link) => link.addEventListener('click', () => closeMobileMenu(true)));
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { closeSearch(); closeMobileMenu(); }
    });
    window.addEventListener('resize', () => {
      if (window.innerWidth > 860 && mobileMenu && mobileMenu.classList.contains('open')) {
        closeMobileMenu(true);
      }
    });
  }

  function initShell() {
    if (autoMount && !document.getElementById('siteHeader')) {
      document.body.insertAdjacentHTML('afterbegin', buildShellHTML());
      document.body.classList.add('has-nh-tabbar');
    }
    if (autoMount && !document.querySelector('.mobile-tab-bar')) {
      document.body.insertAdjacentHTML('beforeend', buildTabBarHTML());
    }
    if (autoFooter && !document.querySelector('.site-footer')) {
      document.body.insertAdjacentHTML('beforeend', buildFooterHTML());
    }
    markActiveNav();
    wireShellInteractions();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initShell);
  } else {
    initShell();
  }
})();
