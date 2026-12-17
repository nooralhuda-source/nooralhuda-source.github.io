(() => {
  'use strict';

  // ---------------------------
  // State
  // ---------------------------
  const STORAGE = {
    saved: 'noor_saved_items_v1',
    lastRead: 'noor_last_read_v1',
    settings: 'noor_settings_v1',
  };

  const state = {
    page: 'home',
    surahs: [],
    currentSurah: 1,
    quranEdition: 'en.sahih',
    quranCache: new Map(), // key: `${surah}:${edition}`
    arabicFontSize: 2.0,
    quranShowTranslation: true,
    quranReciter: 'ar.alafasy',

    books: [],
    groupedBooks: [],
    currentBook: null,
    hadithPage: 1,
    hadithPageSize: 20,
    hadithCache: new Map(), // key: `${bookId}:${page}:${limit}`
    hadithCurrentItems: [],
    hadithTotal: null,

    duas: Array.isArray(window.DUAS_DATA) ? window.DUAS_DATA : [],
    currentDuaId: null,
    duaFilter: 'all',
    duaFontSize: 1.9,

    savedItems: [],
    savedTab: 'all',
    lastRead: null,
    aiSettings: { baseUrl: '', apiKey: '', model: 'gpt-4o-mini' },
  };

  const QURAN_API = 'https://api.alquran.cloud/v1';
  const HADITH_API = 'https://www.thaqalayn-api.net/api/v2';

  // ---------------------------
  // Helpers
  // ---------------------------
  const $ = (id) => document.getElementById(id);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  function escapeHTML(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function debounce(fn, delay = 250) {
    let t;
    return (...args) => {
      clearTimeout(t);
      t = setTimeout(() => fn(...args), delay);
    };
  }

  function setPage(page) {
    state.page = page;
    $$('.page').forEach((p) => p.classList.toggle('active', p.id === `page-${page}`));
    $$('.nav-link[data-page]').forEach((btn) => btn.classList.toggle('active', btn.dataset.page === page));
    // close mobile nav
    const nav = $('mainNav');
    const toggle = $('menuToggle');
    nav.classList.remove('open');
    toggle.setAttribute('aria-expanded', 'false');

    if (page === 'quran') {
      ensureSurahsLoaded();
    } else if (page === 'hadith') {
      ensureBooksLoaded();
    } else if (page === 'duas') {
      ensureDuasLoaded();
    } else if (page === 'saved') {
      renderSavedList();
    } else if (page === 'home') {
      refreshHomeCards();
    }

    // update hash
    const hash = `#${page}`;
    if (location.hash !== hash) {
      history.replaceState(null, '', hash);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function getPageFromHash() {
    const h = (location.hash || '').replace('#', '').trim().toLowerCase();
    if (['home', 'quran', 'hadith', 'duas', 'saved'].includes(h)) return h;
    return 'home';
  }

  function showInlineError(container, message, retryFn) {
    container.innerHTML = `
      <div class="empty-state">
        <div class="empty-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="36" height="36" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="12" cy="12" r="9"/><path d="M9 9l6 6M15 9l-6 6"/></svg>
        </div>
        <h3>Something went wrong</h3>
        <p>${escapeHTML(message)}</p>
        ${retryFn ? '<p style="margin-top:16px;"><button class="btn btn-outline btn-sm" id="retryActionBtn">Try again</button></p>' : ''}
      </div>
    `;
    if (retryFn) {
      const btn = container.querySelector('#retryActionBtn');
      if (btn) btn.addEventListener('click', retryFn);
    }
  }

  function cleanText(text) {
    // API sometimes returns newlines/tags inconsistently
    return String(text ?? '').replace(/\r\n/g, '\n').trim();
  }

  function stripHtml(html) {
    const div = document.createElement('div');
    div.innerHTML = html;
    return (div.textContent || div.innerText || '').trim();
  }

  function formatNumber(n) {
    const num = Number(n);
    return Number.isFinite(num) ? num.toLocaleString() : String(n ?? '');
  }

  function loadJSON(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return fallback;
      return JSON.parse(raw);
    } catch {
      return fallback;
    }
  }
  function saveJSON(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* ignore */ }
  }

  function uid() {
    return 'id_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
  }

  function toast(message) {
    let el = document.querySelector('.toast');
    if (!el) {
      el = document.createElement('div');
      el.className = 'toast';
      document.body.appendChild(el);
    }
    el.textContent = message;
    el.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => el.classList.remove('show'), 1800);
  }

  function loadSavedItems() {
    const items = loadJSON(STORAGE.saved, []);
    state.savedItems = Array.isArray(items) ? items : [];
  }
  function persistSavedItems() {
    saveJSON(STORAGE.saved, state.savedItems);
    updateSavedBadge();
  }
  function isSaved(type, key) {
    return state.savedItems.some((it) => it.type === type && it.key === key);
  }
  function toggleSaved(item) {
    const idx = state.savedItems.findIndex((it) => it.type === item.type && it.key === item.key);
    if (idx >= 0) {
      state.savedItems.splice(idx, 1);
      persistSavedItems();
      renderSavedList();
      return false;
    }
    state.savedItems.unshift({ ...item, savedAt: new Date().toISOString() });
    // cap
    if (state.savedItems.length > 300) state.savedItems.length = 300;
    persistSavedItems();
    renderSavedList();
    return true;
  }
  function updateSavedBadge() {
    const badge = $('savedBadge');
    if (!badge) return;
    const n = state.savedItems.length;
    badge.textContent = n > 0 ? String(n) : '';
    badge.classList.toggle('show', n > 0);
  }

  function loadSettings() {
    const s = loadJSON(STORAGE.settings, {});
    if (s && typeof s === 'object') {
      if (s.quranEdition) state.quranEdition = s.quranEdition;
      if (s.quranReciter) state.quranReciter = s.quranReciter;
      if (typeof s.arabicFontSize === 'number') state.arabicFontSize = s.arabicFontSize;
      if (typeof s.quranShowTranslation === 'boolean') state.quranShowTranslation = s.quranShowTranslation;
      if (s.ai) state.aiSettings = s.ai;
    }
    if (!state.aiSettings) state.aiSettings = { baseUrl: '', apiKey: '', model: 'gpt-4o-mini' };
  }
  function persistSettings() {
    saveJSON(STORAGE.settings, {
      quranEdition: state.quranEdition,
      quranReciter: state.quranReciter,
      arabicFontSize: state.arabicFontSize,
      quranShowTranslation: state.quranShowTranslation,
      ai: state.aiSettings || { baseUrl: '', apiKey: '', model: '' },
    });
  }

  function loadLastRead() {
    const v = loadJSON(STORAGE.lastRead, null);
    if (v && typeof v === 'object') state.lastRead = v;
  }
  function setLastRead(payload) {
    state.lastRead = { ...payload, updatedAt: new Date().toISOString() };
    saveJSON(STORAGE.lastRead, state.lastRead);
    renderContinueCard();
  }

  function formatTimeAgo(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    const diff = Date.now() - d.getTime();
    const min = Math.floor(diff / 60000);
    if (min < 1) return 'Just now';
    if (min < 60) return `${min}m ago`;
    const hr = Math.floor(min / 60);
    if (hr < 24) return `${hr}h ago`;
    const day = Math.floor(hr / 24);
    return `${day}d ago`;
  }

  // ---------------------------
  // Home cards (daily + continue)
  // ---------------------------
  function renderContinueCard() {
    const title = $('continueTitle');
    const meta = $('continueMeta');
    const ref = $('continueRef');
    const btn = $('continueOpen');
    if (!title || !meta || !ref || !btn) return;

    if (!state.lastRead) {
      title.textContent = 'Your last reading will appear here.';
      meta.textContent = 'Open the Quran or save a hadith to get started.';
      ref.textContent = 'No history yet';
      btn.onclick = () => setPage('quran');
      return;
    }

    if (state.lastRead.type === 'quran') {
      title.textContent = `${state.lastRead.surahName || 'Surah'}${state.lastRead.ayah ? `, Ayah ${state.lastRead.ayah}` : ''}`;
      meta.textContent = 'Pick up your Quran reading where you left off.';
      ref.textContent = `Last read ${formatTimeAgo(state.lastRead.updatedAt)}`;
      btn.onclick = async () => {
        setPage('quran');
        await ensureSurahsLoaded();
        await loadSurah(state.lastRead.surah || 1, { ayah: state.lastRead.ayah || 1 });
      };
      return;
    }

    // hadith
    title.textContent = state.lastRead.bookName || 'Hadith reading';
    meta.textContent = state.lastRead.hadithId ? `Hadith #${state.lastRead.hadithId}` : 'Continue your hadith reading.';
    ref.textContent = `Last opened ${formatTimeAgo(state.lastRead.updatedAt)}`;
    btn.onclick = async () => {
      setPage('hadith');
      await ensureBooksLoaded();
      if (state.lastRead.bookId) await selectBook(state.lastRead.bookId);
    };
  }

  const DAILY_HADITHS = [
    { text: "The most complete of believers in faith are those with the best character.", ref: "Prophet Muhammad (s.a.w.w.)", book: "Al-Kafi" },
    { text: "Knowledge is a treasure and practice is the key to it.", ref: "Imam Ali (a.s.)", book: "Ghurar al-Hikam" },
    { text: "The best of people is the one who benefits people.", ref: "Imam Ali (a.s.)", book: "Nahj al-Balagha (attributed)" },
    { text: "Patience is of two kinds: patience over what pains you, and patience against what you covet.", ref: "Imam Ali (a.s.)", book: "Nahj al-Balagha" },
    { text: "He who has no modesty has no religion.", ref: "Imam al-Sadiq (a.s.)", book: "Al-Kafi" },
    { text: "The most beloved of deeds to Allah is that which is most consistent, even if small.", ref: "Prophet Muhammad (s.a.w.w.)", book: "Al-Kafi" },
    { text: "Your brother is your religion, so be careful of whom you befriend.", ref: "Imam al-Sadiq (a.s.)", book: "Al-Kafi" },
    { text: "A believer is a mirror to another believer.", ref: "Prophet Muhammad (s.a.w.w.)", book: "Al-Kafi" },
    { text: "Silence is a garden of reflection.", ref: "Imam Ali (a.s.)", book: "Ghurar al-Hikam" },
    { text: "The heart becomes rusted like iron. It is polished by the remembrance of Allah.", ref: "Imam al-Sadiq (a.s.)", book: "Al-Kafi" },
    { text: "Charity does not decrease wealth.", ref: "Prophet Muhammad (s.a.w.w.)", book: "Bihar al-Anwar" },
    { text: "The one who knows Allah, knows himself.", ref: "Imam Ali (a.s.)", book: "Nahj al-Balagha (attributed)" }
  ];

  function getDayIndex() {
    const now = new Date();
    const start = new Date(now.getFullYear(), 0, 0);
    const diff = now - start;
    const oneDay = 1000 * 60 * 60 * 24;
    return Math.floor(diff / oneDay);
  }

  async function loadDailyAyah() {
    const arEl = $('dailyAyahAr');
    const enEl = $('dailyAyahEn');
    const refEl = $('dailyAyahRef');
    const btn = $('dailyAyahOpen');
    if (!arEl || !enEl || !refEl) return;

    const dayIndex = getDayIndex();
    // Use a deterministic ayah reference based on day (pick from a safe list)
    const ayahRefs = [
      '2:255','2:286','3:139','13:28','94:5','94:6','2:153','16:97','39:53','65:3','8:2','33:33','49:13','3:103','20:114','2:286'
    ];
    const ref = ayahRefs[dayIndex % ayahRefs.length];

    try {
      const res = await fetch(`${QURAN_API}/ayah/${ref}/editions/quran-uthmani,en.sahih`);
      if (!res.ok) throw new Error('Ayah fetch failed');
      const json = await res.json();
      const editions = json.data || [];
      const ar = editions.find(e => e.edition && e.edition.identifier === 'quran-uthmani') || editions[0];
      const en = editions.find(e => e.edition && e.edition.identifier === 'en.sahih') || editions[1];
      if (ar) arEl.textContent = cleanText(ar.text);
      if (en) enEl.textContent = cleanText(en.text);
      const surahNum = (ar && ar.surah && ar.surah.number) ? ar.surah.number : (en && en.surah ? en.surah.number : null);
      const ayahNum = (ar && ar.numberInSurah) ? ar.numberInSurah : (en && en.numberInSurah ? en.numberInSurah : null);
      const surahName = (en && en.surah && en.surah.englishName) ? en.surah.englishName : 'Quran';
      refEl.textContent = `Surah ${surahName} (${surahNum}:${ayahNum})`;
      if (btn) btn.onclick = async () => {
        setPage('quran');
        await ensureSurahsLoaded();
        if (surahNum) await loadSurah(surahNum, { ayah: ayahNum || 1 });
      };
    } catch (e) {
      // fallback static
      arEl.textContent = 'Ø¥ÙÙ†ÙŽÙ‘ Ù…ÙŽØ¹ÙŽ Ø§Ù„Ù’Ø¹ÙØ³Ù’Ø±Ù ÙŠÙØ³Ù’Ø±Ù‹Ø§';
      enEl.textContent = 'Indeed, with hardship comes ease.';
      refEl.textContent = 'Surah Ash-Sharh (94:6)';
      if (btn) btn.onclick = async () => { setPage('quran'); await ensureSurahsLoaded(); await loadSurah(94, { ayah: 6 }); };
    }
  }

  function loadDailyHadith() {
    const textEl = $('dailyHadithText');
    const refEl = $('dailyHadithRef');
    const btn = $('dailyHadithOpen');
    if (!textEl || !refEl) return;
    const item = DAILY_HADITHS[getDayIndex() % DAILY_HADITHS.length];
    textEl.textContent = `"${item.text}"`;
    refEl.textContent = `— ${item.ref}`;
    if (btn) btn.onclick = async () => {
      setPage('hadith');
      await ensureBooksLoaded();
      // Try to open Al-Kafi if present
      const kafi = state.books.find(b => b.bookId === 'Al-Kafi-Volume-1-Kulayni') || state.books[0];
      if (kafi) await selectBook(kafi.bookId);
      // prefill search
      const search = $('hadithSearch');
      if (search) { search.value = (item.text.split(' ').slice(0,2).join(' ')); }
    };
  }

  function refreshHomeCards() {
    renderContinueCard();
    // daily cards are loaded once but keep safe
    const ay = $('dailyAyahAr');
    const ht = $('dailyHadithText');
    if (ay && !ay.dataset.loaded) {
      ay.dataset.loaded = '1';
      loadDailyAyah();
    }
    if (ht && !ht.dataset.loaded) {
      ht.dataset.loaded = '1';
      loadDailyHadith();
    }
  }

  function closeSurahPanelOnMobile() {
    if (window.innerWidth <= 980) {
      const panel = document.querySelector('.surah-panel');
      if (panel) panel.style.display = 'none';
    }
  }
  function openSurahPanelOnMobile() {
    const panel = document.querySelector('.surah-panel');
    if (panel) panel.style.display = '';
  }

  function updateLastReadNote() {
    const el = $('quranLastReadNote');
    if (!el) return;
    if (state.lastRead && state.lastRead.type === 'quran') {
      el.textContent = `Last read: ${state.lastRead.surahName || 'Surah'}${state.lastRead.ayah ? ', Ayah ' + state.lastRead.ayah : ''} (${formatTimeAgo(state.lastRead.updatedAt)})`;
    } else {
      el.textContent = 'Your reading position is saved automatically.';
    }
  }

  function scrollToAyah(num) {
    const el = document.getElementById(`ayah-${num}`);
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    el.classList.add('ayah-highlight');
    setTimeout(() => el.classList.remove('ayah-highlight'), 1800);
  }

  function updateQuranAudioSource() {
    const audio = $('quranAudio');
    const title = $('quranAudioTitle');
    const status = $('quranAudioStatus');
    if (!audio) return;
    const surahMeta = state.surahs.find((s) => Number(s.number) === state.currentSurah);
    if (title) title.textContent = surahMeta ? `${surahMeta.englishName} — ${quranReciterLabel()}` : `Surah ${state.currentSurah}`;
    const src = `https://cdn.islamic.network/quran/audio-surah/128/${encodeURIComponent(state.quranReciter)}/${state.currentSurah}.mp3`;
    if (audio.dataset.src !== src) {
      audio.pause();
      audio.src = src;
      audio.dataset.src = src;
      audio.load();
      setAudioPlayIcon(false);
      if (status) status.textContent = 'Ready to play';
      const prog = $('quranAudioProgress');
      if (prog) prog.value = 0;
      const cur = $('quranAudioCurrent');
      const dur = $('quranAudioDuration');
      if (cur) cur.textContent = '0:00';
      if (dur) dur.textContent = '0:00';
    }
  }

  function quranReciterLabel() {
    const map = {
      'ar.alafasy': 'Mishary Alafasy',
      'ar.abdulbasitmurattal': 'Abdul Basit',
      'ar.husary': 'Mahmoud Al-Husary',
      'ar.minshawi': 'Al-Minshawi'
    };
    return map[state.quranReciter] || 'Reciter';
  }

  // ---------------------------
  // Navigation wiring
  // ---------------------------
  function initNav() {
    $$('.nav-link[data-page]').forEach((btn) => {
      btn.addEventListener('click', () => setPage(btn.dataset.page));
    });
    $$('[data-goto]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const page = btn.getAttribute('data-goto');
        if (page) setPage(page);
      });
    });
    $('brandHome').addEventListener('click', () => setPage('home'));

    const menuToggle = $('menuToggle');
    const mainNav = $('mainNav');
    menuToggle.addEventListener('click', () => {
      const isOpen = mainNav.classList.toggle('open');
      menuToggle.setAttribute('aria-expanded', String(isOpen));
    });

    // close nav when clicking outside
    document.addEventListener('click', (e) => {
      if (!mainNav.classList.contains('open')) return;
      if (mainNav.contains(e.target) || menuToggle.contains(e.target)) return;
      mainNav.classList.remove('open');
      menuToggle.setAttribute('aria-expanded', 'false');
    });

    window.addEventListener('hashchange', () => {
      const p = getPageFromHash();
      if (p !== state.page) setPage(p);
    });
  }

  // ---------------------------
  // Back to top
  // ---------------------------
  function initBackToTop() {
    const btn = $('backToTop');
    const onScroll = () => {
      if (window.scrollY > 500) btn.classList.add('show');
      else btn.classList.remove('show');
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    btn.addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }));
    onScroll();
  }

  // ---------------------------
  // QURAN
  // ---------------------------
  async function ensureSurahsLoaded() {
    if (state.surahs.length) return;
    await loadSurahList();
  }

  async function loadSurahList() {
    const list = $('surahList');
    list.innerHTML = `<div class="list-loading"><span class="spinner" aria-hidden="true"></span><span>Loading surahs...</span></div>`;
    try {
      const res = await fetch(`${QURAN_API}/surah`);
      if (!res.ok) throw new Error(`Failed to load surah list (${res.status})`);
      const json = await res.json();
      const surahs = json.data || [];
      state.surahs = surahs;
      $('surahCountLabel').textContent = `${surahs.length} Surahs`;
      renderSurahList(surahs);

      // Load initial surah (from hash param ? not used; default 1)
      await loadSurah(state.currentSurah);
    } catch (err) {
      console.error(err);
      showInlineError(list, 'Could not load the list of surahs. Please check your connection and try again.', loadSurahList);
      $('readerContent').innerHTML = `
        <div class="empty-state">
          <h3>Unable to load Quran</h3>
          <p>The Quran data could not be fetched right now. Please try again.</p>
        </div>`;
    }
  }

  function renderSurahList(surahs) {
    const list = $('surahList');
    if (!surahs.length) {
      list.innerHTML = `<div class="hadith-note">No surahs found.</div>`;
      return;
    }
    list.innerHTML = surahs.map((s) => {
      const active = Number(s.number) === Number(state.currentSurah) ? 'active' : '';
      return `
        <button class="surah-item ${active}" role="option" data-surah="${s.number}" aria-selected="${active ? 'true' : 'false'}">
          <span class="surah-num">${s.number}</span>
          <span class="surah-item-body">
            <span class="surah-item-en">${escapeHTML(s.englishName)}</span>
            <span class="surah-item-meaning">${escapeHTML(s.englishNameTranslation || '')}</span>
          </span>
          <span class="surah-item-ar" lang="ar" dir="rtl">${escapeHTML(s.name || '')}</span>
        </button>
      `;
    }).join('');

    $$('.surah-item', list).forEach((btn) => {
      btn.addEventListener('click', () => {
        const num = Number(btn.getAttribute('data-surah'));
        if (num) loadSurah(num);
        // on small screens, scroll reader into view
        if (window.innerWidth <= 980) {
          document.querySelector('.reader-panel').scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      });
    });
  }

  function filterSurahList() {
    const q = $('surahSearch').value.trim().toLowerCase();
    if (!q) {
      renderSurahList(state.surahs);
      return;
    }
    const filtered = state.surahs.filter((s) => {
      const hay = `${s.number} ${s.englishName} ${s.englishNameTranslation} ${s.name}`.toLowerCase();
      return hay.includes(q);
    });
    renderSurahList(filtered);
  }

  async function loadSurah(number, opts = {}) {
    state.currentSurah = Number(number);
    updateSurahActive();

    const surahMeta = state.surahs.find((s) => Number(s.number) === state.currentSurah);
    const title = surahMeta ? `${surahMeta.englishName} (${surahMeta.englishNameTranslation})` : `Surah ${state.currentSurah}`;
    $('readerTitle').textContent = surahMeta ? surahMeta.englishName : `Surah ${state.currentSurah}`;
    const meta = $('readerMeta');
    if (meta) {
      meta.textContent = surahMeta ? `${surahMeta.englishNameTranslation} • ${surahMeta.numberOfAyahs} ayahs • ${surahMeta.revelationType}` : '';
    }
    $('readerNavInfo').textContent = `Surah ${state.currentSurah} of 114`;
    document.title = `${surahMeta ? surahMeta.englishName : 'Quran'} — Noor al-Hidayah`;

    // Bismillah display (not shown for Al-Fatiha as it's ayah 1, and not for At-Tawba)
    const bismillah = $('readerBismillah');
    if (state.currentSurah === 1 || state.currentSurah === 9) {
      bismillah.style.display = 'none';
    } else {
      bismillah.style.display = '';
    }

    $('prevSurah').disabled = state.currentSurah <= 1;
    $('nextSurah').disabled = state.currentSurah >= 114;

    // audio source
    updateQuranAudioSource();

    const content = $('readerContent');
    content.innerHTML = `<div class="list-loading"><span class="spinner" aria-hidden="true"></span><span>Loading ${escapeHTML(title)}...</span></div>`;

    try {
      const data = await fetchSurahData(state.currentSurah, state.quranEdition);
      renderSurah(data);
      // persist last read
      setLastRead({
        type: 'quran',
        surah: state.currentSurah,
        ayah: opts.ayah || 1,
        surahName: surahMeta ? surahMeta.englishName : `Surah ${state.currentSurah}`,
        surahNameAr: surahMeta ? surahMeta.name : '',
      });
      updateLastReadNote();
      if (opts.ayah) {
        scrollToAyah(opts.ayah);
      }
      // on mobile, close surah panel after selection
      closeSurahPanelOnMobile();
    } catch (err) {
      console.error(err);
      showInlineError(content, 'Could not load this surah. Please check your connection and try again.', () => loadSurah(state.currentSurah, opts));
    }
  }

  async function fetchSurahData(surahNumber, edition) {
    const key = `${surahNumber}:${edition}`;
    if (state.quranCache.has(key)) return state.quranCache.get(key);

    // Fetch Arabic and translation together
    const url = `${QURAN_API}/surah/${surahNumber}/editions/quran-uthmani,${encodeURIComponent(edition)}`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Surah fetch failed (${res.status})`);
    const json = await res.json();
    const editions = json.data;
    if (!Array.isArray(editions) || editions.length < 2) {
      throw new Error('Unexpected Quran API response');
    }
    // Identify which is Arabic and which is translation
    let arabic = editions.find((e) => e.edition && e.edition.language === 'ar');
    let translation = editions.find((e) => e.edition && e.edition.identifier === edition);
    if (!arabic) arabic = editions[0];
    if (!translation) translation = editions[1];

    const payload = { arabic, translation, edition };
    state.quranCache.set(key, payload);
    return payload;
  }

  function renderSurah(data) {
    const { arabic, translation } = data;
    const ayahsAr = arabic.ayahs || [];
    const ayahsTr = translation.ayahs || [];
    const content = $('readerContent');

    // Build ayah rows by index
    const count = Math.max(ayahsAr.length, ayahsTr.length);
    let html = '';

    for (let i = 0; i < count; i++) {
      const a = ayahsAr[i] || {};
      const t = ayahsTr[i] || {};
      let arText = cleanText(a.text || '');
      // Remove bismillah prefix from first ayah of surahs (except Fatiha) because we show it separately
      if (i === 0 && state.currentSurah !== 1 && state.currentSurah !== 9) {
        arText = arText.replace(/^Ø¨ÙØ³Ù’Ù…Ù\s+Ù±Ù„Ù„ÙŽÙ‘Ù‡Ù\s+Ù±Ù„Ø±ÙŽÙ‘Ø­Ù’Ù…ÙŽÙ°Ù†Ù\s+Ù±Ù„Ø±ÙŽÙ‘Ø­ÙÙŠÙ…Ù\s*/u, '').trim();
        // some variants
        arText = arText.replace(/^Ø¨ÙØ³Û¡Ù…Ù\s+Ù±Ù„Ù„Ù‘ÙŽÙ‡Ù\s+Ù±Ù„Ø±Ù‘ÙŽØ­Û¡Ù…ÙŽÙ€Ù°Ù†Ù\s+Ù±Ù„Ø±Ù‘ÙŽØ­ÙÛŒÙ…Ù\s*/u, '').trim();
      }
      const trText = cleanText(t.text || '');
      const num = a.numberInSurah || t.numberInSurah || (i + 1);
      const surahMeta = state.surahs.find((s) => Number(s.number) === state.currentSurah);
      const saveKey = `ayah:${state.currentSurah}:${num}`;
      const saved = isSaved('ayah', saveKey);

      html += `
        <article class="ayah" id="ayah-${num}" data-ayah="${num}">
          <div class="ayah-top">
            <div class="ayah-side">
              <span class="ayah-num">${num}</span>
              <button class="ayah-action ${saved ? 'saved' : ''}" data-save-ayah="${num}" aria-label="${saved ? 'Remove bookmark' : 'Save ayah'}" title="${saved ? 'Saved' : 'Save ayah'}">
                <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg>
              </button>
              <button class="ayah-action" data-play-ayah="${num}" aria-label="Play from this ayah" title="Play ayah">
                <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor"><path d="M8 5l11 7-11 7z"/></svg>
              </button>
            </div>
            <p class="ayah-ar" dir="rtl" lang="ar" style="font-size:${state.arabicFontSize}rem">${escapeHTML(arText)}</p>
          </div>
          <div class="ayah-translation" style="${state.quranShowTranslation ? '' : 'display:none'}">
            <p>${escapeHTML(trText)}</p>
          </div>
        </article>
      `;
    }

    content.innerHTML = html || '<div class="hadith-note">No ayahs found for this surah.</div>';

    // Wire ayah actions
    $$('.ayah-action[data-save-ayah]', content).forEach((btn) => {
      btn.addEventListener('click', () => {
        const ayahNum = Number(btn.getAttribute('data-save-ayah'));
        const surahMeta = state.surahs.find((s) => Number(s.number) === state.currentSurah);
        const ayahEl = document.getElementById(`ayah-${ayahNum}`);
        const ar = ayahEl ? (ayahEl.querySelector('.ayah-ar')?.textContent || '').trim() : '';
        const tr = ayahEl ? (ayahEl.querySelector('.ayah-translation')?.textContent || '').trim() : '';
        const key = `ayah:${state.currentSurah}:${ayahNum}`;
        const nowSaved = toggleSaved({
          type: 'ayah',
          key,
          surah: state.currentSurah,
          ayah: ayahNum,
          title: `${surahMeta ? surahMeta.englishName : 'Surah ' + state.currentSurah} ${state.currentSurah}:${ayahNum}`,
          subtitle: surahMeta ? surahMeta.englishNameTranslation : '',
          arabic: ar.slice(0, 500),
          text: tr.slice(0, 500),
        });
        btn.classList.toggle('saved', nowSaved);
        btn.setAttribute('aria-label', nowSaved ? 'Remove bookmark' : 'Save ayah');
        btn.setAttribute('title', nowSaved ? 'Saved' : 'Save ayah');
        toast(nowSaved ? 'Ayah saved' : 'Ayah removed from saved');
      });
    });

    $$('.ayah-action[data-play-ayah]', content).forEach((btn) => {
      btn.addEventListener('click', async () => {
        const ayahNum = Number(btn.getAttribute('data-play-ayah'));
        await playSingleAyah(ayahNum);
      });
    });

    // Update header with Arabic name too
    const surahMeta = state.surahs.find((s) => Number(s.number) === state.currentSurah);
    if (surahMeta) {
      $('readerTitle').textContent = `${surahMeta.englishName}`;
      const meta = $('readerMeta');
      if (meta) meta.textContent = `${surahMeta.englishNameTranslation} • ${surahMeta.numberOfAyahs} ayahs • ${surahMeta.revelationType}`;
      $('readerNavInfo').textContent = `Surah ${state.currentSurah} of 114 — ${surahMeta.numberOfAyahs} Ayahs`;
    }
  }

  function updateSurahActive() {
    $$('.surah-item').forEach((btn) => {
      const num = Number(btn.getAttribute('data-surah'));
      const active = num === state.currentSurah;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
    });
  }

  function setAudioPlayIcon(playing) {
    const icon = $('quranAudioPlayIcon');
    if (!icon) return;
    icon.innerHTML = playing
      ? '<path d="M7 5h3v14H7zM14 5h3v14h-3z"/>'
      : '<path d="M8 5l11 7-11 7z"/>';
  }

  function formatTime(sec) {
    if (!Number.isFinite(sec) || sec < 0) return '0:00';
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m}:${String(s).padStart(2, '0')}`;
  }

  async function playSingleAyah(ayahNum) {
    // Use per-ayah audio from AlQuran.cloud CDN (ayah endpoint by global number not known here), so use ayah-by-surah endpoint
    try {
      const surah = state.currentSurah;
      // get global ayah number via API
      const res = await fetch(`${QURAN_API}/ayah/${surah}:${ayahNum}/${encodeURIComponent(state.quranReciter)}`);
      if (!res.ok) throw new Error('Audio fetch failed');
      const json = await res.json();
      const audioUrl = json.data && json.data.audio;
      if (!audioUrl) throw new Error('No audio URL');
      const audio = $('quranAudio');
      audio.pause();
      audio.src = audioUrl;
      audio.dataset.src = audioUrl;
      audio.dataset.mode = 'ayah';
      audio.dataset.ayah = String(ayahNum);
      $('quranAudioTitle').textContent = `${($('readerTitle').textContent || 'Surah')} — Ayah ${ayahNum}`;
      $('quranAudioStatus').textContent = `Playing ayah ${ayahNum}`;
      await audio.play();
      setAudioPlayIcon(true);
      setLastRead({
        type: 'quran',
        surah: state.currentSurah,
        ayah: ayahNum,
        surahName: (state.surahs.find(x=>x.number===state.currentSurah)||{}).englishName || `Surah ${state.currentSurah}`,
      });
      updateLastReadNote();
    } catch (e) {
      console.error(e);
      toast('Could not play this ayah right now.');
    }
  }

  function initQuranControls() {
    $('surahSearch').addEventListener('input', debounce(filterSurahList, 150));

    $('prevSurah').addEventListener('click', () => {
      if (state.currentSurah > 1) {
        loadSurah(state.currentSurah - 1);
        document.querySelector('.reader-panel').scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    });
    $('nextSurah').addEventListener('click', () => {
      if (state.currentSurah < 114) {
        loadSurah(state.currentSurah + 1);
        document.querySelector('.reader-panel').scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    });

    $('editionSelect').addEventListener('change', (e) => {
      state.quranEdition = e.target.value;
      persistSettings();
      loadSurah(state.currentSurah);
    });

    const reciter = $('reciterSelect');
    if (reciter) {
      reciter.addEventListener('change', (e) => {
        state.quranReciter = e.target.value;
        persistSettings();
        updateQuranAudioSource();
        toast('Reciter updated');
      });
    }

    $('fontInc').addEventListener('click', () => {
      state.arabicFontSize = Math.min(3.2, +(state.arabicFontSize + 0.15).toFixed(2));
      applyArabicFontSize();
      persistSettings();
    });
    $('fontDec').addEventListener('click', () => {
      state.arabicFontSize = Math.max(1.4, +(state.arabicFontSize - 0.15).toFixed(2));
      applyArabicFontSize();
      persistSettings();
    });

    const toggleTr = $('toggleQuranTranslation');
    if (toggleTr) {
      toggleTr.addEventListener('change', (e) => {
        state.quranShowTranslation = e.target.checked;
        persistSettings();
        $$('.ayah-translation').forEach(el => { el.style.display = state.quranShowTranslation ? '' : 'none'; });
      });
    }

    // mobile toggle for surah list
    $('toggleSurahList').addEventListener('click', () => {
      const panel = document.querySelector('.surah-panel');
      if (panel.style.display === 'none') panel.style.display = ''; else panel.style.display = 'none';
    });
    const closeBtn = $('closeSurahList');
    if (closeBtn) closeBtn.addEventListener('click', closeSurahPanelOnMobile);

    // Jump to ayah
    const jump = () => {
      const n = Number($('ayahJumpInput').value);
      if (!Number.isFinite(n) || n < 1) return;
      scrollToAyah(n);
      setLastRead({
        type: 'quran',
        surah: state.currentSurah,
        ayah: n,
        surahName: (state.surahs.find(x=>x.number===state.currentSurah)||{}).englishName || `Surah ${state.currentSurah}`,
      });
      updateLastReadNote();
    };
    $('ayahJumpBtn').addEventListener('click', jump);
    $('ayahJumpInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); jump(); } });

    // last read button
    const lastBtn = $('quranLastReadBtn');
    if (lastBtn) {
      lastBtn.addEventListener('click', async () => {
        if (state.lastRead && state.lastRead.type === 'quran') {
          await loadSurah(state.lastRead.surah || 1, { ayah: state.lastRead.ayah || 1 });
        } else {
          toast('No saved reading position yet.');
        }
      });
    }

    // Audio controls
    const audio = $('quranAudio');
    const playBtn = $('quranAudioPlay');
    const stopBtn = $('quranAudioStop');
    const prog = $('quranAudioProgress');
    const status = $('quranAudioStatus');

    if (playBtn && audio) {
      playBtn.addEventListener('click', async () => {
        try {
          if (audio.paused) {
            // if src was ayah-mode from a previous single play, reset to surah
            const surahSrc = `https://cdn.islamic.network/quran/audio-surah/128/${encodeURIComponent(state.quranReciter)}/${state.currentSurah}.mp3`;
            if (audio.dataset.mode === 'ayah' || audio.dataset.src !== surahSrc) {
              updateQuranAudioSource();
            }
            await audio.play();
            setAudioPlayIcon(true);
            if (status) status.textContent = 'Playing';
          } else {
            audio.pause();
            setAudioPlayIcon(false);
            if (status) status.textContent = 'Paused';
          }
        } catch (e) {
          console.error(e);
          if (status) status.textContent = 'Could not play audio';
          toast('Audio could not be played (check connection).');
        }
      });
    }
    if (stopBtn && audio) {
      stopBtn.addEventListener('click', () => {
        audio.pause();
        audio.currentTime = 0;
        setAudioPlayIcon(false);
        if (status) status.textContent = 'Stopped';
      });
    }
    if (audio) {
      audio.addEventListener('timeupdate', () => {
        const cur = $('quranAudioCurrent');
        const dur = $('quranAudioDuration');
        if (cur) cur.textContent = formatTime(audio.currentTime);
        if (dur) dur.textContent = formatTime(audio.duration || 0);
        if (prog && audio.duration) prog.value = String((audio.currentTime / audio.duration) * 100);
      });
      audio.addEventListener('loadedmetadata', () => {
        const dur = $('quranAudioDuration');
        if (dur) dur.textContent = formatTime(audio.duration || 0);
      });
      audio.addEventListener('ended', () => {
        setAudioPlayIcon(false);
        if (status) status.textContent = 'Finished';
      });
      audio.addEventListener('play', () => setAudioPlayIcon(true));
      audio.addEventListener('pause', () => { if (audio.currentTime < (audio.duration || 0)) setAudioPlayIcon(false); });
    }
    if (prog && audio) {
      prog.addEventListener('input', () => {
        if (!audio.duration) return;
        audio.currentTime = (Number(prog.value) / 100) * audio.duration;
      });
    }
  }

  function applyArabicFontSize() {
    $$('.ayah-ar').forEach((el) => { el.style.fontSize = state.arabicFontSize + 'rem'; });
    $$('.dua-ar').forEach((el) => { el.style.fontSize = state.duaFontSize + 'rem'; });
  }
  // ---------------------------
  // HADITH
  // ---------------------------
  async function ensureBooksLoaded() {
    if (state.books.length) return;
    await loadBooks();
  }

  async function loadBooks() {
    const list = $('bookList');
    list.innerHTML = `<div class="list-loading"><span class="spinner" aria-hidden="true"></span><span>Loading books...</span></div>`;
    try {
      const res = await fetch(`${HADITH_API}/allbooks`);
      if (!res.ok) throw new Error(`Books fetch failed (${res.status})`);
      const books = await res.json();
      if (!Array.isArray(books)) throw new Error('Unexpected books response');
      // Sort by name then volume
      books.sort((a, b) => {
        const an = (a.BookName || a.bookId || '').localeCompare(b.BookName || b.bookId || '');
        if (an !== 0) return an;
        return (a.volume || 0) - (b.volume || 0);
      });
      state.books = books;
      state.groupedBooks = groupBooks(books);
      $('bookCountLabel').textContent = `${books.length} books available`;
      $('homeHadithCount').textContent = `${books.length} books • Thousands of narrations`;

      renderBookList(state.groupedBooks);

      // Auto-select a good default (Al-Kafi Volume 1 if present)
      const defaultBook = books.find((b) => b.bookId === 'Al-Kafi-Volume-1-Kulayni') || books[0];
      if (defaultBook) {
        await selectBook(defaultBook.bookId);
      }
    } catch (err) {
      console.error(err);
      showInlineError(list, 'Could not load the Hadith book list. Please check your connection and try again.', loadBooks);
    }
  }

  function groupBooks(books) {
    const groups = new Map();
    for (const b of books) {
      const key = b.BookName || 'Other';
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(b);
    }
    // preserve insertion order but sort group names with some preference
    const preferred = ['Al-KÄfi', 'Nahj al-BalÄgha', 'Man LÄ Yaá¸¥á¸uruh al-FaqÄ«h', 'TahdhÄ«b al-Aá¸¥kÄm', 'Al-AmÄlÄ«', 'Al-Tawá¸¥Ä«d'];
    const entries = Array.from(groups.entries());
    entries.sort((a, b) => {
      const ia = preferred.indexOf(a[0]);
      const ib = preferred.indexOf(b[0]);
      if (ia !== -1 && ib !== -1) return ia - ib;
      if (ia !== -1) return -1;
      if (ib !== -1) return 1;
      return a[0].localeCompare(b[0]);
    });
    return entries.map(([name, items]) => ({ name, items }));
  }

  function renderBookList(groups) {
    const list = $('bookList');
    if (!groups.length) {
      list.innerHTML = `<div class="hadith-note">No books found.</div>`;
      return;
    }
    let html = '';
    for (const group of groups) {
      html += `<div class="book-group-label">${escapeHTML(group.name)}</div>`;
      for (const b of group.items) {
        const active = state.currentBook && state.currentBook.bookId === b.bookId ? 'active' : '';
        const volLabel = b.volume ? `Volume ${b.volume}` : '';
        const countLabel = (b.idRangeMax && b.idRangeMin) ? `${formatNumber(b.idRangeMax - b.idRangeMin + 1)} narrations` : '';
        const meta = [volLabel, b.author].filter(Boolean).join(' • ');
        const meta2 = countLabel ? `<span class="book-item-meta">${escapeHTML(countLabel)}</span>` : '';
        html += `
          <button class="book-item ${active}" role="option" data-book-id="${escapeHTML(b.bookId)}" aria-selected="${active ? 'true' : 'false'}">
            <span class="book-item-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M5 4.5A1.5 1.5 0 0 1 6.5 3H20v15H6.5A1.5 1.5 0 0 0 5 19.5z"/><path d="M5 18.5A1.5 1.5 0 0 1 6.5 17H20"/></svg>
            </span>
            <span class="book-item-body">
              <span class="book-item-name">${escapeHTML(b.BookName || b.bookId)}${b.volume ? ` <span style="color:#6a7a76;font-weight:500;">Vol. ${b.volume}</span>` : ''}</span>
              <span class="book-item-meta">${escapeHTML(meta || b.englishName || '')}</span>
              ${meta2}
            </span>
          </button>
        `;
      }
    }
    list.innerHTML = html;

    $$('.book-item', list).forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-book-id');
        if (id) {
          await selectBook(id);
          if (window.innerWidth <= 980) {
            document.querySelector('.hadith-reader-panel').scrollIntoView({ behavior: 'smooth', block: 'start' });
          }
        }
      });
    });
  }

  function filterBookList() {
    const q = $('bookSearch').value.trim().toLowerCase();
    if (!q) {
      renderBookList(state.groupedBooks);
      return;
    }
    const filtered = state.books.filter((b) => {
      const hay = `${b.BookName} ${b.englishName} ${b.author} ${b.bookId} ${b.volume || ''}`.toLowerCase();
      return hay.includes(q);
    });
    renderBookList(groupBooks(filtered));
  }

  async function selectBook(bookId) {
    const book = state.books.find((b) => b.bookId === bookId);
    if (!book) return;
    state.currentBook = book;
    state.hadithPage = 1;
    state.hadithTotal = null;
    state.hadithCurrentItems = [];
    $('hadithSearch').value = '';
    $('hadithJump').value = '';

    // Update header
    $('hadithBookTitle').textContent = book.BookName + (book.volume ? ` — Volume ${book.volume}` : '');
    $('hadithBookAuthor').textContent = [book.author, book.englishName ? `(${book.englishName})` : ''].filter(Boolean).join(' ');
    const desc = $('hadithBookDesc');
    if (book.bookDescription) {
      desc.textContent = book.bookDescription;
      desc.classList.add('show');
    } else {
      desc.textContent = '';
      desc.classList.remove('show');
    }

    const meta = $('hadithBookMeta');
    const pills = [];
    if (book.idRangeMin != null && book.idRangeMax != null) {
      pills.push(`<span class="meta-pill">${formatNumber(book.idRangeMax - book.idRangeMin + 1)} narrations</span>`);
    }
    if (book.translator) pills.push(`<span class="meta-pill">Translator: ${escapeHTML(book.translator)}</span>`);
    if (book.volume) pills.push(`<span class="meta-pill">Volume ${escapeHTML(book.volume)}</span>`);
    pills.push(`<span class="meta-pill">Source: Thaqalayn API</span>`);
    meta.innerHTML = pills.join('');

    updateBookActive();
    setLastRead({ type: 'hadith', bookId: book.bookId, bookName: book.BookName + (book.volume ? ` (Vol. ${book.volume})` : '') });
    await loadHadithPage();
  }

  function updateBookActive() {
    $$('.book-item').forEach((btn) => {
      const active = state.currentBook && btn.getAttribute('data-book-id') === state.currentBook.bookId;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
    });
  }

  async function loadHadithPage() {
    const book = state.currentBook;
    if (!book) return;
    const content = $('hadithContent');
    content.innerHTML = `<div class="list-loading"><span class="spinner" aria-hidden="true"></span><span>Loading narrations...</span></div>`;
    $('hadithPageInfo').textContent = 'Loading...';
    $('hadithPrev').disabled = true;
    $('hadithNext').disabled = true;

    const cacheKey = `${book.bookId}:${state.hadithPage}:${state.hadithPageSize}`;
    try {
      let payload;
      if (state.hadithCache.has(cacheKey)) {
        payload = state.hadithCache.get(cacheKey);
      } else {
        const url = `${HADITH_API}/${encodeURIComponent(book.bookId)}?page=${state.hadithPage}&limit=${state.hadithPageSize}`;
        const res = await fetch(url);
        if (!res.ok) throw new Error(`Hadith fetch failed (${res.status})`);
        payload = await res.json();
        state.hadithCache.set(cacheKey, payload);
      }

      // API shape can vary; handle common shapes
      const items = Array.isArray(payload) ? payload
        : Array.isArray(payload.data) ? payload.data
        : Array.isArray(payload.hadiths) ? payload.hadiths
        : Array.isArray(payload.results) ? payload.results
        : [];

      // total count
      let total = null;
      if (payload && typeof payload === 'object' && !Array.isArray(payload)) {
        total = payload.total ?? payload.totalCount ?? payload.count ?? payload.totalItems ?? null;
      }
      if (total == null && book.idRangeMin != null && book.idRangeMax != null) {
        total = (book.idRangeMax - book.idRangeMin + 1);
      }
      state.hadithTotal = total;
      state.hadithCurrentItems = items;

      renderHadithItems(items);
      updateHadithPager(items.length, total);
    } catch (err) {
      console.error(err);
      showInlineError(content, 'Could not load narrations for this book. The Thaqalayn API may be temporarily unavailable. Please try again.', loadHadithPage);
      $('hadithPageInfo').textContent = '—';
    }
  }

  function renderHadithItems(items) {
    const content = $('hadithContent');
    if (!items || !items.length) {
      content.innerHTML = `
        <div class="empty-state">
          <div class="empty-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="36" height="36" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M12 6.5c-1.5-1.8-4-2.5-6.5-2.5H4v14h1.5c2.5 0 5 .7 6.5 2.5m0-13.5c1.5-1.8 4-2.5 6.5-2.5H20v14h-1.5c-2.5 0-5 .7-6.5 2.5m0-13.5V20"/></svg>
          </div>
          <h3>No narrations found</h3>
          <p>There are no narrations to display for this page.</p>
        </div>`;
      return;
    }

    content.innerHTML = items.map((h) => renderHadithCard(h)).join('');

    // Wire save buttons
    $$('.save-btn[data-save-hadith]', content).forEach((btn) => {
      btn.addEventListener('click', () => {
        const hadithId = btn.getAttribute('data-save-hadith');
        const h = (state.hadithCurrentItems || []).find(x => String(x.id ?? x.number ?? x.hadithNumber ?? '') === String(hadithId));
        const book = state.currentBook;
        if (!h || !book) return;
        const key = `hadith:${book.bookId}:${hadithId}`;
        const english = cleanText(h.englishText || h.english || h.text || '');
        const arabic = cleanText(h.arabicText || h.arabic || '');
        const nowSaved = toggleSaved({
          type: 'hadith',
          key,
          bookId: book.bookId,
          bookName: book.BookName + (book.volume ? ` (Vol. ${book.volume})` : ''),
          hadithId: hadithId,
          title: `${book.BookName}${book.volume ? ' Vol. ' + book.volume : ''} — Hadith #${hadithId}`,
          subtitle: [h.category, h.chapter].filter(Boolean).join(' — '),
          arabic: arabic.slice(0, 800),
          text: english.slice(0, 800),
        });
        btn.classList.toggle('saved', nowSaved);
        btn.setAttribute('aria-label', nowSaved ? 'Remove saved hadith' : 'Save hadith');
        const label = btn.querySelector('span');
        if (label) label.textContent = nowSaved ? 'Saved' : 'Save';
        toast(nowSaved ? 'Hadith saved' : 'Hadith removed from saved');
      });
    });
  }

  function renderHadithCard(h) {
    const num = h.id ?? h.number ?? h.hadithNumber ?? '';
    const chapter = h.chapter || h.chapterName || h.section || '';
    const category = h.category || h.bookSection || '';
    const arabic = cleanText(h.arabicText || h.arabic || '');
    const english = cleanText(h.englishText || h.english || h.text || '');
    const behbudi = h.behbudiGrading || h.grading || h.grade || '';
    const majlisi = h.majlisiGrading || '';
    const volume = h.volume || '';
    const book = h.book || (state.currentBook ? state.currentBook.BookName : '');
    const bookId = (state.currentBook && state.currentBook.bookId) || h.bookId || '';
    const saveKey = `hadith:${bookId}:${num}`;
    const saved = isSaved('hadith', saveKey);

    const metaLine = [category, chapter].filter(Boolean).join(' — ');

    // Format English into paragraphs
    const enParas = english
      ? english.split(/\n{2,}/).map(p => `<p>${escapeHTML(p.trim()).replace(/\n/g, '<br>')}</p>`).join('')
      : '<p style="color:#7a8785;font-style:italic;">English translation not available for this narration.</p>';

    return `
      <article class="hadith-card" id="hadith-${escapeHTML(String(num))}" data-hadith-id="${escapeHTML(String(num))}">
        <div class="hadith-card-head">
          <div class="hadith-card-head-left">
            <span class="hadith-num">Hadith #${escapeHTML(String(num))}</span>
            ${metaLine ? `<span class="hadith-chapter">${escapeHTML(metaLine)}</span>` : ''}
          </div>
          <button class="save-btn ${saved ? 'saved' : ''}" data-save-hadith="${escapeHTML(String(num))}" aria-label="${saved ? 'Remove saved hadith' : 'Save hadith'}">
            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg>
            <span>${saved ? 'Saved' : 'Save'}</span>
          </button>
        </div>
        ${arabic ? `<div class="hadith-ar" dir="rtl" lang="ar">${escapeHTML(arabic).replace(/\n/g, '<br>')}</div>` : ''}
        <div class="hadith-en">${enParas}</div>
        <div class="hadith-card-footer">
          ${book ? `<span class="hadith-badge">${escapeHTML(book)}${volume ? ` v.${escapeHTML(String(volume))}` : ''}</span>` : ''}
          ${behbudi ? `<span class="hadith-badge">Grading: ${escapeHTML(behbudi)}</span>` : ''}
          ${majlisi ? `<span class="hadith-badge">Majlisi: ${escapeHTML(majlisi)}</span>` : ''}
        </div>
      </article>
    `;
  }

  function updateHadithPager(itemsCount, total) {
    const page = state.hadithPage;
    const limit = state.hadithPageSize;
    const totalPages = total ? Math.max(1, Math.ceil(total / limit)) : null;

    $('hadithPrev').disabled = page <= 1;
    if (totalPages) {
      $('hadithNext').disabled = page >= totalPages;
      $('hadithPageInfo').textContent = `Page ${page} of ${totalPages}`;
    } else {
      // unknown total: allow next if we got a full page
      $('hadithNext').disabled = itemsCount < limit;
      $('hadithPageInfo').textContent = `Page ${page}`;
    }
  }

  function initHadithControls() {
    $('bookSearch').addEventListener('input', debounce(filterBookList, 150));

    $('hadithPrev').addEventListener('click', async () => {
      if (state.hadithPage > 1) {
        state.hadithPage -= 1;
        await loadHadithPage();
        document.querySelector('.hadith-reader-panel').scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    });
    $('hadithNext').addEventListener('click', async () => {
      state.hadithPage += 1;
      await loadHadithPage();
      document.querySelector('.hadith-reader-panel').scrollIntoView({ behavior: 'smooth', block: 'start' });
    });

    $('hadithJumpBtn').addEventListener('click', jumpToHadith);
    $('hadithJump').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); jumpToHadith(); }
    });

    // Filter currently loaded narrations (client-side on the current page)
    $('hadithSearch').addEventListener('input', debounce(() => {
      const q = $('hadithSearch').value.trim().toLowerCase();
      if (!q) {
        renderHadithItems(state.hadithCurrentItems);
        return;
      }
      const filtered = state.hadithCurrentItems.filter((h) => {
        const hay = `${h.id || ''} ${h.chapter || ''} ${h.category || ''} ${h.englishText || ''} ${h.arabicText || ''}`.toLowerCase();
        return hay.includes(q);
      });
      renderHadithItems(filtered);
      $('hadithPageInfo').textContent = `Showing ${filtered.length} of ${state.hadithCurrentItems.length} on this page`;
    }, 200));

    // Mobile toggle for book list
    $('toggleBookList').addEventListener('click', () => {
      const panel = document.querySelector('.book-panel');
      panel.style.display = panel.style.display === 'none' ? '' : 'none';
    });
  }

  async function jumpToHadith() {
    const book = state.currentBook;
    if (!book) return;
    const raw = $('hadithJump').value;
    const num = Number(raw);
    if (!Number.isFinite(num) || num < 1) return;

    // Calculate which page this hadith would be on based on idRangeMin
    const min = Number(book.idRangeMin || 1);
    const offset = num - min;
    if (offset < 0) return;
    const targetPage = Math.floor(offset / state.hadithPageSize) + 1;
    state.hadithPage = targetPage;
    await loadHadithPage();

    // After load, scroll to the specific hadith card if present
    requestAnimationFrame(() => {
      const card = document.getElementById(`hadith-${num}`);
      if (card) {
        card.scrollIntoView({ behavior: 'smooth', block: 'center' });
        card.style.boxShadow = 'inset 3px 0 0 var(--gold)';
        setTimeout(() => { card.style.boxShadow = ''; }, 1800);
      } else {
        document.querySelector('.hadith-reader-panel').scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    });
  }
  // ---------------------------
  // DUAS
  // ---------------------------
  function ensureDuasLoaded() {
    if ($('duaList').dataset.loaded === 'true') return;
    renderDuaList();
    $('duaList').dataset.loaded = 'true';
    // select first dua by default
    if (!state.currentDuaId && state.duas.length) {
      selectDua(state.duas[0].id);
    }
  }

  function getFilteredDuas() {
    const q = $('duaSearch').value.trim().toLowerCase();
    return state.duas.filter((d) => {
      const matchesFilter = state.duaFilter === 'all' || d.category === state.duaFilter;
      if (!matchesFilter) return false;
      if (!q) return true;
      const hay = `${d.name} ${d.nameAr || ''} ${d.description || ''} ${d.when || ''} ${d.category || ''}`.toLowerCase();
      return hay.includes(q);
    });
  }

  function renderDuaList() {
    const list = $('duaList');
    const duas = getFilteredDuas();
    $('duaCountLabel').textContent = `${state.duas.length} duas`;
    $('homeDuaCount').textContent = `${state.duas.length} duas • Arabic & translation`;

    if (!duas.length) {
      list.innerHTML = `<div class="hadith-note">No duas match your search.</div>`;
      return;
    }

    list.innerHTML = duas.map((d) => {
      const active = state.currentDuaId === d.id ? 'active' : '';
      const icon = categoryIcon(d.category);
      return `
        <button class="dua-item ${active}" role="option" data-dua-id="${escapeHTML(d.id)}" aria-selected="${active ? 'true' : 'false'}">
          <span class="dua-item-icon" aria-hidden="true">${icon}</span>
          <span class="dua-item-body">
            <span class="dua-item-name">${escapeHTML(d.name)}</span>
            <span class="dua-item-meta">${escapeHTML(d.when || '')}</span>
            <span class="dua-item-tag">${escapeHTML(d.category || 'dua')}</span>
          </span>
        </button>
      `;
    }).join('');

    $$('.dua-item', list).forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-dua-id');
        if (id) {
          selectDua(id);
          if (window.innerWidth <= 980) {
            document.querySelector('.dua-reader-panel').scrollIntoView({ behavior: 'smooth', block: 'start' });
          }
        }
      });
    });
  }

  function categoryIcon(cat) {
    switch (cat) {
      case 'daily': return 'â˜€';
      case 'weekly': return 'âœ¦';
      case 'ramadan': return 'â˜¾';
      case 'special': return 'âœº';
      default: return 'â–';
    }
  }

  function selectDua(id) {
    const dua = state.duas.find((d) => d.id === id);
    if (!dua) return;
    state.currentDuaId = id;

    $('duaTitle').textContent = dua.name;
    $('duaMeta').textContent = [dua.when, dua.source].filter(Boolean).join(' • ');
    const desc = $('duaDesc');
    if (dua.description) {
      desc.textContent = dua.description;
      desc.style.display = 'block';
    } else {
      desc.textContent = '';
      desc.style.display = 'none';
    }

    renderDuaContent(dua);
    renderDuaList(); // refresh active state
  }

  function renderDuaContent(dua) {
    const container = $('duaContent');
    const showArabic = $('toggleArabic').checked;
    const showTranslit = $('toggleTranslit').checked;
    const showTranslation = $('toggleTranslation').checked;

    let html = '';

    if (dua.bismillah) {
      html += `
        <div class="dua-bismillah">
          <p class="bismillah-ar" dir="rtl" lang="ar" style="${showArabic ? '' : 'display:none'}">Ø¨ÙØ³Ù’Ù…Ù Ù±Ù„Ù„ÙŽÙ‘Ù‡Ù Ù±Ù„Ø±ÙŽÙ‘Ø­Ù’Ù…ÙŽÙ°Ù†Ù Ù±Ù„Ø±ÙŽÙ‘Ø­ÙÙŠÙ…Ù</p>
          <p class="bismillah-en" style="${showTranslation ? '' : 'display:none'}">In the name of Allah, the Most Gracious, the Most Merciful</p>
        </div>
      `;
    }

    const passages = Array.isArray(dua.passages) ? dua.passages : [];
    passages.forEach((p, idx) => {
      html += `
        <div class="dua-passage">
          <span class="dua-passage-num">${idx + 1}</span>
          ${p.ar ? `<p class="dua-ar" dir="rtl" lang="ar" style="font-size:${state.duaFontSize}rem;${showArabic ? '' : 'display:none'}">${escapeHTML(p.ar)}</p>` : ''}
          ${p.translit ? `<p class="dua-translit" style="${showTranslit ? '' : 'display:none'}">${escapeHTML(p.translit)}</p>` : ''}
          ${p.en ? `<p class="dua-translation" style="${showTranslation ? '' : 'display:none'}">${escapeHTML(p.en)}</p>` : ''}
        </div>
      `;
    });

    if (!passages.length) {
      html += `<div class="hadith-note">This dua's text will be added soon.</div>`;
    }

    // Source note
    html += `
      <div class="hadith-note" style="margin-top:8px; border-top:1px dashed #e6dfd2; padding-top:18px;">
        <span style="color:#7a8683;">Source: ${escapeHTML(dua.source || 'Traditional Shia sources')}</span>
      </div>
    `;

    container.innerHTML = html;
  }

  function initDuaControls() {
    $('duaSearch').addEventListener('input', debounce(renderDuaList, 150));

    $$('.filter-chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        $$('.filter-chip').forEach((c) => c.classList.remove('active'));
        chip.classList.add('active');
        state.duaFilter = chip.getAttribute('data-filter') || 'all';
        renderDuaList();
      });
    });

    const rerenderCurrentDua = () => {
      const dua = state.duas.find((d) => d.id === state.currentDuaId);
      if (dua) renderDuaContent(dua);
    };

    $('toggleArabic').addEventListener('change', rerenderCurrentDua);
    $('toggleTranslit').addEventListener('change', rerenderCurrentDua);
    $('toggleTranslation').addEventListener('change', rerenderCurrentDua);

    $('duaFontInc').addEventListener('click', () => {
      state.duaFontSize = Math.min(3.2, +(state.duaFontSize + 0.15).toFixed(2));
      rerenderCurrentDua();
    });
    $('duaFontDec').addEventListener('click', () => {
      state.duaFontSize = Math.max(1.3, +(state.duaFontSize - 0.15).toFixed(2));
      rerenderCurrentDua();
    });

    $('toggleDuaList').addEventListener('click', () => {
      const panel = document.querySelector('.dua-list-panel');
      panel.style.display = panel.style.display === 'none' ? '' : 'none';
    });
  }
  // ---------------------------
  // Saved page
  // ---------------------------
  function renderSavedList() {
    const container = $('savedList');
    if (!container) return;
    const tab = state.savedTab || 'all';
    const items = state.savedItems.filter(it => tab === 'all' ? true : it.type === tab);

    if (!items.length) {
      container.innerHTML = `
        <div class="empty-state saved-empty">
          <div class="empty-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="36" height="36" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg>
          </div>
          <h3>${tab === 'all' ? 'No saved items yet' : `No saved ${tab === 'ayah' ? 'ayahs' : 'hadiths'} yet`}</h3>
          <p>${tab === 'hadith' ? 'Save a hadith from the Hadith collection and it will appear here.' : tab === 'ayah' ? 'Save an ayah from the Quran reader and it will appear here.' : 'Save an ayah from the Quran reader or a hadith from the Hadith collection, and they will appear here.'}</p>
        </div>`;
      return;
    }

    container.innerHTML = items.map((it) => {
      const isAyah = it.type === 'ayah';
      const icon = isAyah
        ? '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v16H6.5A2.5 2.5 0 0 0 4 21.5v-16z"/><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/></svg>'
        : '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M12 6.5c-1.5-1.8-4-2.5-6.5-2.5H4v14h1.5c2.5 0 5 .7 6.5 2.5m0-13.5c1.5-1.8 4-2.5 6.5-2.5H20v14h-1.5c-2.5 0-5 .7-6.5 2.5m0-13.5V20"/></svg>';
      const text = it.text || it.arabic || '';
      return `
        <article class="saved-item">
          <div class="saved-item-icon" aria-hidden="true">${icon}</div>
          <div class="saved-item-body">
            <p class="saved-item-type">${isAyah ? 'Quran Ayah' : 'Hadith'}</p>
            <h3 class="saved-item-title">${escapeHTML(it.title || '')}</h3>
            ${it.subtitle ? `<p class="daily-ref" style="margin-bottom:8px;">${escapeHTML(it.subtitle)}</p>` : ''}
            <p class="saved-item-text">${escapeHTML(text)}</p>
          </div>
          <div class="saved-item-actions">
            <button class="btn btn-small btn-soft" data-open-saved="${escapeHTML(it.key)}">Open</button>
            <button class="btn-icon" data-remove-saved="${escapeHTML(it.key)}" aria-label="Remove saved item" title="Remove">
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M6 6l12 12M18 6 6 18"/></svg>
            </button>
          </div>
        </article>
      `;
    }).join('');

    $$('.saved-item [data-open-saved]', container).forEach(btn => {
      btn.addEventListener('click', async () => {
        const key = btn.getAttribute('data-open-saved');
        const item = state.savedItems.find(x => x.key === key);
        if (!item) return;
        if (item.type === 'ayah') {
          setPage('quran');
          await ensureSurahsLoaded();
          await loadSurah(item.surah, { ayah: item.ayah || 1 });
        } else if (item.type === 'hadith') {
          setPage('hadith');
          await ensureBooksLoaded();
          if (item.bookId) {
            await selectBook(item.bookId);
            // try to jump to hadith number
            if (item.hadithId) {
              const input = $('hadithJump');
              if (input) input.value = String(item.hadithId);
              await jumpToHadith();
            }
          }
        }
      });
    });

    $$('.saved-item [data-remove-saved]', container).forEach(btn => {
      btn.addEventListener('click', () => {
        const key = btn.getAttribute('data-remove-saved');
        const item = state.savedItems.find(x => x.key === key);
        if (item) {
          toggleSaved(item);
          toast('Removed from saved');
          // refresh Quran/hadith buttons if visible
          if (state.page === 'quran') {
            $$('.ayah-action[data-save-ayah]').forEach(b => {
              const n = Number(b.getAttribute('data-save-ayah'));
              const k = `ayah:${state.currentSurah}:${n}`;
              const saved = isSaved('ayah', k);
              b.classList.toggle('saved', saved);
            });
          }
        }
      });
    });
  }

  function initSavedControls() {
    $$('.saved-tabs [data-saved-tab]').forEach(btn => {
      btn.addEventListener('click', () => {
        $$('.saved-tabs [data-saved-tab]').forEach(b => { b.classList.remove('active'); b.setAttribute('aria-selected', 'false'); });
        btn.classList.add('active');
        btn.setAttribute('aria-selected', 'true');
        state.savedTab = btn.getAttribute('data-saved-tab') || 'all';
        renderSavedList();
      });
    });
    const clearBtn = $('clearSavedBtn');
    if (clearBtn) {
      clearBtn.addEventListener('click', () => {
        if (!state.savedItems.length) { toast('No saved items to clear'); return; }
        if (!confirm('Remove all saved items from this device?')) return;
        state.savedItems = [];
        persistSavedItems();
        renderSavedList();
        toast('Saved items cleared');
      });
    }
  }

  // ---------------------------
  // AI Assistant (offline-first + optional external API)
  // ---------------------------
  function initAI() {
    const fab = $('aiFab');
    const drawer = $('aiDrawer');
    const close = $('aiCloseBtn');
    const form = $('aiForm');
    const input = $('aiInput');
    const settingsBtn = $('aiSettingsBtn');
    const settingsPanel = $('aiSettingsPanel');
    const saveSettingsBtn = $('aiSaveSettings');
    const clearSettingsBtn = $('aiClearSettings');

    if (!fab || !drawer) return;

    const open = () => { drawer.classList.add('open'); drawer.setAttribute('aria-hidden', 'false'); fab.setAttribute('aria-expanded', 'true'); setTimeout(() => input && input.focus(), 100); };
    const closeDrawer = () => { drawer.classList.remove('open'); drawer.setAttribute('aria-hidden', 'true'); fab.setAttribute('aria-expanded', 'false'); };

    fab.addEventListener('click', () => { if (drawer.classList.contains('open')) closeDrawer(); else open(); });
    close.addEventListener('click', closeDrawer);

    settingsBtn.addEventListener('click', () => {
      settingsPanel.classList.toggle('open');
      // populate
      $('aiApiBase').value = (state.aiSettings && state.aiSettings.baseUrl) || '';
      $('aiApiKey').value = (state.aiSettings && state.aiSettings.apiKey) || '';
      $('aiModel').value = (state.aiSettings && state.aiSettings.model) || 'gpt-4o-mini';
    });

    saveSettingsBtn.addEventListener('click', () => {
      state.aiSettings = {
        baseUrl: $('aiApiBase').value.trim(),
        apiKey: $('aiApiKey').value.trim(),
        model: $('aiModel').value.trim() || 'gpt-4o-mini',
      };
      persistSettings();
      toast('AI settings saved on this device');
      settingsPanel.classList.remove('open');
    });

    clearSettingsBtn.addEventListener('click', () => {
      state.aiSettings = { baseUrl: '', apiKey: '', model: 'gpt-4o-mini' };
      persistSettings();
      $('aiApiBase').value = '';
      $('aiApiKey').value = '';
      $('aiModel').value = 'gpt-4o-mini';
      toast('AI settings cleared');
    });

    $$('.ai-suggestion').forEach(btn => {
      btn.addEventListener('click', () => {
        const prompt = btn.getAttribute('data-ai-prompt') || btn.textContent;
        input.value = prompt;
        form.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
      });
    });

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const text = input.value.trim();
      if (!text) return;
      input.value = '';
      appendAiMessage('user', escapeHTML(text));
      await handleAiQuery(text);
    });
  }

  function appendAiMessage(role, html, id) {
    const wrap = $('aiMessages');
    const div = document.createElement('div');
    div.className = `ai-msg ${role === 'user' ? 'ai-msg-user' : 'ai-msg-bot'}`;
    if (id) div.id = id;
    div.innerHTML = `<div class="ai-msg-bubble">${html}</div>`;
    wrap.appendChild(div);
    wrap.scrollTop = wrap.scrollHeight;
    return div;
  }

  function updateAiMessage(id, html) {
    const el = document.getElementById(id);
    if (el) {
      const bubble = el.querySelector('.ai-msg-bubble');
      if (bubble) bubble.innerHTML = html;
      const wrap = $('aiMessages');
      wrap.scrollTop = wrap.scrollHeight;
    }
  }

  async function handleAiQuery(text) {
    const q = text.toLowerCase();
    const typingId = 'ai_typing_' + Date.now();
    appendAiMessage('bot', `<p class="ai-typing">Thinking...</p>`, typingId);

    // Primary: backend-powered Noor AI (key stays on the server).
    try {
      const answer = await callBackendAI(text);
      updateAiMessage(typingId, formatAiText(answer));
      return;
    } catch (err) {
      console.error('Backend AI unavailable, trying configured provider or local helper.', err);
    }

    // Optional: user-configured OpenAI-compatible provider.
    if (state.aiSettings && state.aiSettings.apiKey && state.aiSettings.baseUrl) {
      try {
        const answer = await callExternalAI(text);
        updateAiMessage(typingId, formatAiText(answer));
        return;
      } catch (err) {
        console.error(err);
        // fall back to local
      }
    }

    try {
      const answer = await localAIAnswer(text, q);
      updateAiMessage(typingId, answer);
    } catch (err) {
      console.error(err);
      updateAiMessage(typingId, `<p>Sorry, I couldn't answer that right now. Please check your connection and try again.</p>`);
    }
  }

  function getNoorAiEndpoint() {
    const raw = String(window.NOOR_AI_ENDPOINT || '').trim();
    if (!raw) return '/api/chat';
    if (/\/api\/chat\/?$/.test(raw)) return raw;
    return raw.replace(/\/+$/, '') + '/api/chat';
  }

  async function callBackendAI(userText) {
    const res = await fetch(getNoorAiEndpoint(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: String(userText || '').slice(0, 4000) })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg = (data && data.error) ? data.error : 'AI service unavailable.';
      throw new Error(msg);
    }
    const reply = data && data.reply;
    if (!reply || typeof reply !== 'string') throw new Error('Invalid AI response');
    return reply.trim();
  }

  function formatAiText(text) {
    const safe = escapeHTML(String(text || '')).replace(/\n\n/g, '</p><p>').replace(/\n/g, '<br>');
    return `<p>${safe}</p>`;
  }

  async function callExternalAI(userText) {
    const { baseUrl, apiKey, model } = state.aiSettings;
    const url = baseUrl.replace(/\/$/, '') + '/chat/completions';
    const system = `You are Noor AI, a helpful assistant inside a Shia Islamic website (Noor al-Hidayah). Be respectful, accurate, and gentle. Help users find Quran ayahs, understand hadith themes, suggest duas, and navigate the site. When unsure, say so. Keep answers concise and practical.`;
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model: model || 'gpt-4o-mini',
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: userText }
        ],
        temperature: 0.4
      })
    });
    if (!res.ok) throw new Error('AI API error ' + res.status);
    const json = await res.json();
    const content = json?.choices?.[0]?.message?.content;
    if (!content) throw new Error('No AI content');
    return content;
  }

  async function localAIAnswer(text, q) {
    // Intent: find ayah / quran search
    if (q.includes('ayah') || q.includes('verse') || q.includes('quran') || q.includes('surah')) {
      // try to detect surah:ayah reference
      const refMatch = q.match(/(\d{1,3})\s*[:\/]\s*(\d{1,3})/);
      if (refMatch) {
        const sNum = Number(refMatch[1]);
        const aNum = Number(refMatch[2]);
        return await answerAyahRef(sNum, aNum);
      }
      // "surah yasin ayah 5" etc
      const surahNumMatch = q.match(/surah\s+(\d{1,3})/);
      const ayahNumMatch = q.match(/ayah\s+(\d{1,3})/);
      if (surahNumMatch) {
        const sNum = Number(surahNumMatch[1]);
        const aNum = ayahNumMatch ? Number(ayahNumMatch[1]) : 1;
        return await answerAyahRef(sNum, aNum);
      }
      // search by keyword
      const keywords = extractKeywords(text, ['ayah','verse','quran','surah','about','find','show','me','a','an','the','of','on','for','please']);
      if (keywords.length) {
        return await answerQuranSearch(keywords.join(' '));
      }
    }

    // Hadith
    if (q.includes('hadith') || q.includes('narration') || q.includes('riwayat')) {
      const keywords = extractKeywords(text, ['hadith','narration','riwayat','about','find','show','me','a','an','the','of','on','for','please','from','ahlul','bayt']);
      if (keywords.length) {
        return await answerHadithSearch(keywords.join(' '));
      }
      return `<p>I can help you explore hadiths. Open the <button class="ai-inline-link" data-ai-nav="hadith">Hadith section</button> and use the search box, or tell me a topic (for example: "hadith about patience").</p>`;
    }

    // Dua
    if (q.includes('dua') || q.includes('supplication') || q.includes('kumayl') || q.includes('tawassul') || q.includes('nudba') || q.includes('ahd') || q.includes('iftitah') || q.includes('sabah') || q.includes('ashura') || q.includes('thursday')) {
      return answerDuaSuggestion(text, q);
    }

    // Navigation / help
    if (q.includes('save') || q.includes('bookmark')) {
      return `<p>You can save items for later:</p><p>• In the <button class="ai-inline-link" data-ai-nav="quran">Quran reader</button>, tap the bookmark icon next to any ayah.<br>• In <button class="ai-inline-link" data-ai-nav="hadith">Hadith</button>, tap <strong>Save</strong> on any narration.<br>• Then open <button class="ai-inline-link" data-ai-nav="saved">Saved</button> to revisit them anytime.</p>`;
    }
    if (q.includes('hello') || q.includes('salam') || q.includes('salaam') || q.includes('hi')) {
      return `<p>Wa alaikum assalam! I can help you find a Quran ayah, look up a hadith topic, suggest a dua, or guide you around the site. What would you like to read?</p>`;
    }
    if (q.includes('reflection') || q.includes('daily')) {
      return `<p>Here's a simple reflection for today:</p><p>"${escapeHTML(DAILY_HADITHS[getDayIndex() % DAILY_HADITHS.length].text)}"</p><p class="ai-msg-hint">— ${escapeHTML(DAILY_HADITHS[getDayIndex() % DAILY_HADITHS.length].ref)}</p><p>You can also read today's ayah on the <button class="ai-inline-link" data-ai-nav="home">Home page</button>.</p>`;
    }

    // General fallback: try Quran search if it looks like a topic
    const keywords = extractKeywords(text, ['what','is','tell','me','about','the','a','an','of','on','for','please','give','some','i','want','to','read','learn']);
    if (keywords.length >= 1 && keywords.length <= 4) {
      // Try Quran search first
      const quran = await answerQuranSearch(keywords.join(' '), true);
      if (quran) return quran;
      return answerDuaSuggestion(text, q) || `<p>I can help with that. Try asking for an <strong>ayah about a topic</strong>, a <strong>hadith about a topic</strong>, or a <strong>dua</strong> for an occasion. You can also browse the <button class="ai-inline-link" data-ai-nav="quran">Quran</button>, <button class="ai-inline-link" data-ai-nav="hadith">Hadith</button>, and <button class="ai-inline-link" data-ai-nav="duas">Duas</button> sections.</p>`;
    }

    return `<p>I can help you with:</p><p>• <strong>Quran:</strong> "Find an ayah about patience" or "Show 2:255"<br>• <strong>Hadith:</strong> "Show me a hadith about knowledge"<br>• <strong>Duas:</strong> "What dua for Thursday night?"<br>• <strong>Saved:</strong> "How do I save a hadith?"</p><p class="ai-msg-hint">Tip: You can also connect your own AI API in settings for broader conversational answers.</p>`;
  }

  function extractKeywords(text, stopWords) {
    const stop = new Set(stopWords);
    return String(text || '')
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter(w => w.length > 2 && !stop.has(w))
      .slice(0, 5);
  }

  async function answerAyahRef(surah, ayah) {
    try {
      const res = await fetch(`${QURAN_API}/ayah/${surah}:${ayah}/editions/quran-uthmani,en.sahih`);
      if (!res.ok) throw new Error('not found');
      const json = await res.json();
      const editions = json.data || [];
      const ar = editions.find(e => e.edition && e.edition.identifier === 'quran-uthmani') || editions[0];
      const en = editions.find(e => e.edition && e.edition.identifier === 'en.sahih') || editions[1];
      const surahName = (en && en.surah && en.surah.englishName) ? en.surah.englishName : `Surah ${surah}`;
      return `
        <p><strong>${escapeHTML(surahName)} (${surah}:${ayah})</strong></p>
        <p dir="rtl" lang="ar" style="font-family:var(--font-arabic); font-size:1.35rem; line-height:2; text-align:right; color:#1f4a41;">${escapeHTML(cleanText(ar?.text || ''))}</p>
        <p>${escapeHTML(cleanText(en?.text || ''))}</p>
        <p><button class="ai-inline-link" data-ai-open-quran="${surah}:${ayah}">Open in Quran reader</button></p>
      `;
    } catch (e) {
      return `<p>I couldn't find that ayah reference. Try a format like <strong>2:255</strong> or "Surah 36 ayah 12".</p>`;
    }
  }

  async function answerQuranSearch(query, silentFail) {
    try {
      const res = await fetch(`${QURAN_API}/search/${encodeURIComponent(query)}/all/en.sahih`);
      if (!res.ok) throw new Error('search failed');
      const json = await res.json();
      const matches = (json.data && json.data.matches) ? json.data.matches.slice(0, 3) : [];
      if (!matches.length) {
        if (silentFail) return null;
        return `<p>I couldn't find Quran matches for "<strong>${escapeHTML(query)}</strong>". Try different keywords, or browse the <button class="ai-inline-link" data-ai-nav="quran">Quran reader</button>.</p>`;
      }
      const items = matches.map(m => {
        const s = m.surah?.number;
        const a = m.numberInSurah;
        const name = m.surah?.englishName || `Surah ${s}`;
        return `
          <div style="margin:10px 0; padding:10px 0; border-top:1px solid #edf0ec;">
            <p style="margin-bottom:6px;"><strong>${escapeHTML(name)} (${s}:${a})</strong></p>
            <p style="margin-bottom:6px;">${escapeHTML(cleanText(m.text || ''))}</p>
            <p><button class="ai-inline-link" data-ai-open-quran="${s}:${a}">Open ayah</button></p>
          </div>`;
      }).join('');
      return `<p>I found these ayahs related to "<strong>${escapeHTML(query)}</strong>":</p>${items}`;
    } catch (e) {
      if (silentFail) return null;
      return `<p>I couldn't search the Quran right now. Please check your connection, or open the <button class="ai-inline-link" data-ai-nav="quran">Quran reader</button>.</p>`;
    }
  }

  async function answerHadithSearch(query) {
    // Search in currently loaded book if available; otherwise suggest opening a book
    if (state.currentBook && state.hadithCurrentItems && state.hadithCurrentItems.length) {
      const q = query.toLowerCase();
      const matches = state.hadithCurrentItems.filter(h => {
        const hay = `${h.englishText || ''} ${h.arabicText || ''} ${h.chapter || ''} ${h.category || ''}`.toLowerCase();
        return q.split(/\s+/).some(w => w.length > 2 && hay.includes(w));
      }).slice(0, 3);
      if (matches.length) {
        const items = matches.map(h => {
          const num = h.id ?? h.number ?? '';
          const en = cleanText(h.englishText || h.text || '').slice(0, 220);
          return `
            <div style="margin:10px 0; padding:10px 0; border-top:1px solid #edf0ec;">
              <p style="margin-bottom:6px;"><strong>Hadith #${escapeHTML(String(num))}</strong> <span style="color:#6a7a76;">(${escapeHTML(state.currentBook.BookName || '')})</span></p>
              <p style="margin-bottom:6px;">${escapeHTML(en)}${en.length >= 220 ? '...' : ''}</p>
              <p><button class="ai-inline-link" data-ai-open-hadith="${escapeHTML(String(num))}">Open hadith</button></p>
            </div>`;
        }).join('');
        return `<p>From the currently loaded book (<strong>${escapeHTML(state.currentBook.BookName || '')}</strong>), here are matches for "<strong>${escapeHTML(query)}</strong>":</p>${items}<p class="ai-msg-hint">Tip: open a book in Hadith and use the page search for more results.</p>`;
      }
    }

    // No loaded book match / no book loaded: guide user
    return `<p>I can help you find hadiths about "<strong>${escapeHTML(query)}</strong>".</p><p>For the best result, open the <button class="ai-inline-link" data-ai-nav="hadith">Hadith section</button>, choose a book (like Al-Kafi), and use the search/filter box. You can also save hadiths you like for later.</p><p class="ai-msg-hint">The site loads hadiths directly from the Thaqalayn collection.</p>`;
  }

  function answerDuaSuggestion(text, q) {
    const duas = state.duas || [];
    const map = [
      { keys: ['kumayl'], id: 'dua-kumayl' },
      { keys: ['tawassul'], id: 'dua-tawassul' },
      { keys: ['nudba'], id: 'dua-nudba' },
      { keys: ['ahd'], id: 'dua-ahd' },
      { keys: ['faraj'], id: 'dua-faraj' },
      { keys: ['sabah', 'morning'], id: 'dua-sabah' },
      { keys: ['iftitah', 'ramadan'], id: 'dua-iftitah' },
      { keys: ['ashura', 'husayn'], id: 'dua-ashura' },
      { keys: ['mashlool', 'illness', 'sick'], id: 'dua-mashlool' },
      { keys: ['yastasheer', 'hardship', 'distress'], id: 'dua-yastasheer' },
      { keys: ['makarim', 'character', 'akhlaq'], id: 'dua-makarim' },
      { keys: ['ziyarat'], id: 'ziyarat-ashura' },
      { keys: ['evening', 'night'], id: 'daily-evening-short' },
      { keys: ['thursday'], id: 'dua-kumayl' },
    ];
    for (const m of map) {
      if (m.keys.some(k => q.includes(k))) {
        const dua = duas.find(d => d.id === m.id);
        if (dua) {
          return `<p>A good choice is <strong>${escapeHTML(dua.name)}</strong>.</p><p>${escapeHTML(dua.description || '')}</p><p><button class="ai-inline-link" data-ai-open-dua="${escapeHTML(dua.id)}">Open this dua</button></p>`;
        }
      }
    }
    // generic
    if (q.includes('dua') || q.includes('supplication')) {
      const suggestions = ['dua-kumayl','dua-tawassul','dua-sabah','dua-faraj'].map(id => duas.find(d=>d.id===id)).filter(Boolean);
      return `<p>Here are some duas you can read:</p>${suggestions.map(d => `<p>• <button class="ai-inline-link" data-ai-open-dua="${escapeHTML(d.id)}">${escapeHTML(d.name)}</button> <span style="color:#6a7a76;">— ${escapeHTML(d.when || '')}</span></p>`).join('')}<p>You can browse the full collection in <button class="ai-inline-link" data-ai-nav="duas">Duas</button>.</p>`;
    }
    return null;
  }

  // Delegate AI inline link clicks
  function initAIDelegation() {
    document.addEventListener('click', async (e) => {
      const nav = e.target.closest('[data-ai-nav]');
      if (nav) {
        const page = nav.getAttribute('data-ai-nav');
        if (page) { setPage(page); }
        return;
      }
      const openQ = e.target.closest('[data-ai-open-quran]');
      if (openQ) {
        const ref = openQ.getAttribute('data-ai-open-quran') || '';
        const [s,a] = ref.split(':').map(Number);
        if (s) {
          setPage('quran');
          await ensureSurahsLoaded();
          await loadSurah(s, { ayah: a || 1 });
        }
        return;
      }
      const openH = e.target.closest('[data-ai-open-hadith]');
      if (openH) {
        const num = openH.getAttribute('data-ai-open-hadith');
        setPage('hadith');
        const input = $('hadithJump');
        if (input && num) { input.value = num; await jumpToHadith(); }
        return;
      }
      const openD = e.target.closest('[data-ai-open-dua]');
      if (openD) {
        const id = openD.getAttribute('data-ai-open-dua');
        setPage('duas');
        ensureDuasLoaded();
        if (id) selectDua(id);
        return;
      }
    });
  }

  // ---------------------------
  // Init
  // ---------------------------
  function init() {
    loadSettings();
    loadSavedItems();
    loadLastRead();
    updateSavedBadge();

    initNav();
    initBackToTop();
    initQuranControls();
    initHadithControls();
    initDuaControls();
    initSavedControls();
    initAI();
    initAIDelegation();

    // Apply settings to controls
    const editionSel = $('editionSelect');
    if (editionSel) editionSel.value = state.quranEdition;
    const reciterSel = $('reciterSelect');
    if (reciterSel) reciterSel.value = state.quranReciter;
    const toggleTr = $('toggleQuranTranslation');
    if (toggleTr) toggleTr.checked = !!state.quranShowTranslation;

    // Initial page from hash
    const initial = getPageFromHash();
    setPage(initial);
    refreshHomeCards();
    updateLastReadNote();

    // Preload counts for home
    $('homeDuaCount').textContent = `${state.duas.length} duas • Arabic & translation`;

    // Warm-load surah list in background for snappier UX
    if (initial !== 'quran') {
      setTimeout(() => { ensureSurahsLoaded().catch(() => {}); }, 400);
    }
    if (initial !== 'hadith') {
      setTimeout(() => { ensureBooksLoaded().catch(() => {}); }, 800);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();

