// Noor Al Huda — Homepage Controller
// Shell (header, search overlay, spring sheet, tab bar, 5-ayah streak engine)
// is provided by js/noor-shell.js.
// Explore carousel is provided by js/explore-carousel.js.

(function () {
  'use strict';

  const QURAN_LAST_READ_KEY = 'noorLastRead';
  const HADITH_URL = 'https://raw.githubusercontent.com/MohammedArab1/ThaqalaynAPI/refs/heads/main/V2/ThaqalaynData/allBooks.json';
  const HADITH_CACHE_KEY = 'noorDailyHadithV3';

  // Books whose local folder structure uses /{slug}/{volume}/{categoryId}/index.html
  const VOLUME_SLUGS = new Set(['kafi', 'faqih', 'uyun']);

  // Books verified to support ?openHadithId=<id>#<chapter> deep-linking & scrolling
  // (excludes 'wasail', whose chapter pages do not handle openHadithId)
  const DEEP_LINK_SLUGS = new Set([
    'kafi', 'faqih', 'uyun', 'nahj', 'tawhid', 'khisal', 'al-amali',
    'kamal', 'kamil', 'thawab', 'ghaybah', 'al-ghaybah', 'duafa',
    'mujam', 'zuhd', 'fadail', 'sifat', 'akhbar', 'momin', 'huquq'
  ]);

  // Embedded fallback matching books.json so deep-links still resolve on file:// or slow networks
  const FALLBACK_BOOK_SLUGS = {
    'Kitāb al-Zuhd': 'zuhd',
    'Kitāb al-Tawḥīd': 'tawhid',
    'Kitāb al-Ḍuʿafāʾ': 'duafa',
    'Al-Kāfi': 'kafi',
    'Muʿjam al-Aḥādīth al-Muʿtabara': 'mujam',
    'Al-Khiṣāl': 'khisal',
    "'Uyūn akhbār al-Riḍā": 'uyun',
    'Al-Amālī': 'al-amali',
    'Kitāb al-Ghayba': 'al-ghaybah',
    'Kitab-al-Ghayba-Numani': 'ghaybah',
    'Thawāb al-Aʿmāl wa ʿiqāb al-Aʿmāl': 'thawab',
    'Kāmil al-Ziyārāt': 'kamil',
    'Faḍaʾil al-Shīʿa': 'fadail',
    'Ṣifāt al-Shīʿa': 'sifat',
    'Maʿānī al-ʾAkhbār': 'akhbar',
    'Kitāb al-Muʾmināt': 'momin',
    'Nahj al-Balāgha': 'nahj',
    'Risālat al-Ḥuqūq': 'huquq',
    'Man Lā Yaḥḍuruh al-Faqīh': 'faqih',
    'Kamāl al-Dīn wa Tamām al-Niʿma': 'kamal'
  };

  function safeGet(k) { try { return localStorage.getItem(k); } catch (_) { return null; } }
  function safeSet(k, v) { try { localStorage.setItem(k, v); } catch (_) {} }
  function parseJSON(raw) { try { return raw ? JSON.parse(raw) : null; } catch (_) { return null; } }
  function setText(id, v) { const el = document.getElementById(id); if (el && typeof v === 'string') el.textContent = v; }

  function cleanText(str) {
    return String(str == null ? '' : str)
      .replace(/<[^>]*>/g, ' ')
      .replace(/&nbsp;/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/\s+/g, ' ')
      .trim();
  }

  function quoteText(str) {
    const s = cleanText(str);
    if (!s) return '';
    if ((/^"/.test(s) && /"$/.test(s)) || (/^“/.test(s) && /”$/.test(s))) return s;
    if (/["“”]/.test(s)) return s;
    return '\u201C' + s + '\u201D';
  }

  function todayKey() {
    const d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  function dayOfYear(d) {
    const start = new Date(d.getFullYear(), 0, 0);
    return Math.floor((d - start) / 86400000);
  }

  function dailyIndex(total) {
    const key = todayKey();
    let hash = 0;
    for (let i = 0; i < key.length; i++) {
      hash = ((hash << 5) - hash) + key.charCodeAt(i);
      hash |= 0;
    }
    return Math.abs(hash) % total;
  }

  // ═══════════════════════════════════════════════════════════════
  // 1. CONTINUE READING & 5-AYAH DAILY STREAK UI
  // ═══════════════════════════════════════════════════════════════
  function renderStreakUI() {
    if (!window.NoorStreaks) return;
    const state = window.NoorStreaks.getState();

    setText('overallStreakValue', String(state.streak));
    setText('dailyGoalCount', Math.min(state.todayCount, state.dailyGoal) + ' / ' + state.dailyGoal + ' ayahs');

    const progressEl = document.getElementById('goalSegments');
    if (progressEl) {
      const filled = Math.min(state.todayCount, state.dailyGoal);
      progressEl.setAttribute('aria-valuenow', String(filled));
      progressEl.classList.toggle('complete', state.completedToday);
      Array.from(progressEl.children).forEach((seg, idx) => {
        seg.classList.toggle('filled', idx < filled);
      });
    }

    const weekNames = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
    const todayName = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][new Date().getDay()];
    const dotsContainer = document.getElementById('weekDays');
    if (dotsContainer) {
      Array.from(dotsContainer.querySelectorAll('.week-dot')).forEach((dot, idx) => {
        const day = weekNames[idx];
        dot.classList.toggle('active', Boolean(state.weekActivity && state.weekActivity[day]));
        dot.classList.toggle('today', day === todayName);
      });
    }

    const note = document.getElementById('journeyNote');
    if (note) {
      if (state.completedToday) {
        note.textContent = 'Daily goal complete. Your ' + state.streak + '-day streak is saved privately on this device.';
      } else if (state.todayCount > 0) {
        note.textContent = state.todayCount + ' of ' + state.dailyGoal + ' ayahs read today — ' + state.remaining + ' more to reach your daily goal.';
      } else if (state.streak > 0) {
        note.textContent = 'Read ' + state.dailyGoal + ' ayahs today to keep your ' + state.streak + '-day streak going.';
      } else {
        note.textContent = 'Read ' + state.dailyGoal + ' ayahs today to start your streak. Progress stays privately on this device.';
      }
    }
  }

  function loadContinueReading() {
    const surahEl = document.getElementById('continueSurah');
    const metaEl = document.getElementById('continueMeta');
    const btnEl = document.getElementById('continueReadingBtn');
    if (!surahEl || !metaEl || !btnEl) return;

    const last = parseJSON(safeGet(QURAN_LAST_READ_KEY));
    if (last && last.id) {
      const id = parseInt(last.id, 10);
      const ayah = parseInt(last.ayah, 10);
      if (id > 0) {
        if (last.type === 'juz') {
          surahEl.textContent = 'Juz ' + id;
          metaEl.textContent = 'Pick up where you left off on this device.';
          btnEl.href = 'quran/index.html?juz=' + encodeURIComponent(String(id));
          return;
        }
        if (last.type === 'surah') {
          const name = window.NoorStreaks ? window.NoorStreaks.surahName(id) : ('Surah ' + id);
          surahEl.textContent = 'Surah ' + name;
          if (ayah > 0) {
            metaEl.textContent = 'Ayah ' + ayah + ' \u00B7 Pick up where you left off';
            btnEl.href = 'quran/index.html?surah=' + encodeURIComponent(String(id)) + '&ayah=' + encodeURIComponent(String(ayah)) + '#ayah-' + encodeURIComponent(String(ayah));
          } else {
            metaEl.textContent = 'Pick up where you left off on this device.';
            btnEl.href = 'quran/index.html?surah=' + encodeURIComponent(String(id));
          }
          return;
        }
      }
    }

    surahEl.textContent = 'Surah Yasin';
    metaEl.textContent = 'Ayah 1 \u00B7 Open the Quran to begin';
    btnEl.href = 'quran/index.html?surah=36&ayah=1#ayah-1';
  }

  window.addEventListener('noor:streak-updated', renderStreakUI);
  window.addEventListener('storage', (e) => {
    if (e.key === 'nooralhuda_streaks_v1') renderStreakUI();
    if (e.key === QURAN_LAST_READ_KEY) loadContinueReading();
  });

  // ═══════════════════════════════════════════════════════════════
  // 2. DAILY AYAH (exact ?surah=X&ayah=Y#ayah-Y deep-link + audio)
  // ═══════════════════════════════════════════════════════════════
  const dailyAyahState = { surah: 94, ayah: 6, globalNumber: 5962, audio: null, playing: false };

  function getDailyAyahNumber() {
    const now = new Date();
    const idx = dayOfYear(now) + now.getFullYear() * 367;
    return (idx % 6236) + 1;
  }

  function setDailyAyahUI(arText, enText, surahName, surahNumber, ayahInSurah, globalNum) {
    setText('dailyAyahArabic', arText);
    setText('dailyAyahTranslation', quoteText(enText));
    setText('dailyAyahReference', 'Surah ' + surahName + ' (' + surahNumber + ':' + ayahInSurah + ')');
    const link = document.getElementById('ayahTafsirBtn');
    if (link) {
      link.href = 'quran/index.html?surah=' + encodeURIComponent(String(surahNumber)) +
        '&ayah=' + encodeURIComponent(String(ayahInSurah)) +
        '#ayah-' + encodeURIComponent(String(ayahInSurah));
    }
    dailyAyahState.surah = surahNumber;
    dailyAyahState.ayah = ayahInSurah;
    dailyAyahState.globalNumber = globalNum;
  }

  async function loadDailyAyah() {
    if (!document.getElementById('dailyAyahArabic')) return;
    try {
      const ayahNum = getDailyAyahNumber();
      const res = await fetch('https://api.alquran.cloud/v1/ayah/' + ayahNum + '/editions/quran-uthmani,en.sahih');
      if (!res.ok) throw new Error('Ayah fetch failed');
      const json = await res.json();
      const data = json && json.data;
      if (!Array.isArray(data) || data.length < 2) throw new Error('Invalid ayah data');
      const ar = data[0];
      const en = data[1];
      const surahNumber = (en.surah && en.surah.number) || (ar.surah && ar.surah.number) || 94;
      const surahName = (en.surah && en.surah.englishName) ||
        (window.NoorStreaks ? window.NoorStreaks.surahName(surahNumber) : 'Ash-Sharh');
      const ayahInSurah = en.numberInSurah || ar.numberInSurah || 6;
      setDailyAyahUI(ar.text || '', en.text || '', surahName, surahNumber, ayahInSurah, ar.number || en.number || ayahNum);
    } catch (_) {
      setDailyAyahUI('إِنَّ مَعَ الْعُسْرِ يُسْرًا', 'Indeed, with hardship comes ease.', 'Ash-Sharh', 94, 6, 5962);
    }
  }

  function bindAyahAudio() {
    const btn = document.getElementById('playAyahBtn');
    const label = document.getElementById('playAyahLabel');
    const status = document.getElementById('ayahAudioStatus');
    if (!btn) return;
    function setStatus(msg) { if (status) status.textContent = msg || ''; }
    function update() {
      btn.classList.toggle('is-playing', dailyAyahState.playing);
      if (label) label.textContent = dailyAyahState.playing ? 'Pause' : 'Listen';
      btn.setAttribute('aria-pressed', dailyAyahState.playing ? 'true' : 'false');
    }

    btn.addEventListener('click', () => {
      try {
        if (!dailyAyahState.audio) {
          dailyAyahState.audio = new Audio('https://cdn.islamic.network/quran/audio/128/ar.alafasy/' + dailyAyahState.globalNumber + '.mp3');
          dailyAyahState.audio.preload = 'none';
          dailyAyahState.audio.addEventListener('ended', () => { dailyAyahState.playing = false; update(); setStatus(''); });
          dailyAyahState.audio.addEventListener('error', () => { dailyAyahState.playing = false; update(); setStatus('Recitation unavailable right now.'); });
        }
        if (dailyAyahState.playing) {
          dailyAyahState.audio.pause();
          dailyAyahState.playing = false;
          update();
          setStatus('Paused.');
          return;
        }
        setStatus('Loading recitation...');
        const p = dailyAyahState.audio.play();
        if (p && typeof p.then === 'function') {
          p.then(() => { dailyAyahState.playing = true; update(); setStatus('Playing recitation.'); })
            .catch(() => { dailyAyahState.playing = false; update(); setStatus('Could not play audio.'); });
        } else {
          dailyAyahState.playing = true; update(); setStatus('Playing recitation.');
        }
      } catch (_) {
        dailyAyahState.playing = false; update(); setStatus('Could not play audio.');
      }
    });
  }

  // ═══════════════════════════════════════════════════════════════
  // 3. DAILY HADITH (exact collection file + chapter + scroll + modal)
  // ═══════════════════════════════════════════════════════════════
  const FALLBACK_HADITH = {
    arabicText: 'أَكْمَلُ الْمُؤْمِنِينَ إِيمَانًا أَحْسَنُهُمْ خُلُقًا',
    englishText: 'The most complete of believers in faith are those with the best character.',
    ref: 'al-Kafi \u00B7 Kitab al-Iman',
    badge: 'al-Kafi',
    href: 'kafi/home.html',
    id: null,
    label: 'Browse al-Kafi'
  };

  let activeHadithId = null;

  async function loadBookSlugMap() {
    try {
      const res = await fetch('books.json');
      if (!res.ok) throw new Error('books.json unavailable');
      const json = await res.json();
      if (json && typeof json === 'object') return Object.assign({}, FALLBACK_BOOK_SLUGS, json);
    } catch (_) {}
    return FALLBACK_BOOK_SLUGS;
  }

  function resolveBookSlug(bookName, slugMap) {
    if (!bookName) return null;
    if (slugMap[bookName]) return slugMap[bookName];
    const norm = String(bookName).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    for (const [key, slug] of Object.entries(slugMap)) {
      const kNorm = key.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      if (kNorm === norm || norm.includes(kNorm) || kNorm.includes(norm)) return slug;
    }
    return null;
  }

  function buildExactHadithUrl(h, slugMap) {
    const slug = resolveBookSlug(h.book, slugMap);
    if (!slug || !DEEP_LINK_SLUGS.has(slug)) return null;
    const cat = h.categoryId != null ? String(h.categoryId) : '';
    const ch = h.chapterInCategoryId != null ? String(h.chapterInCategoryId) : '';
    const id = h.id != null ? String(h.id) : '';
    if (!cat || !id) return null;

    let path;
    if (VOLUME_SLUGS.has(slug)) {
      if (h.volume == null) return null;
      path = slug + '/' + encodeURIComponent(String(h.volume)) + '/' + encodeURIComponent(cat) + '/index.html';
    } else {
      path = slug + '/' + encodeURIComponent(cat) + '/index.html';
    }
    return path + '?openHadithId=' + encodeURIComponent(id) + (ch ? ('#' + encodeURIComponent(ch)) : '');
  }

  function renderHadith(h) {
    const arEl = document.getElementById('hadithArabic');
    const enEl = document.getElementById('hadithEnglish');
    const srcEl = document.getElementById('hadithSource');
    const badgeEl = document.getElementById('hadithBadge');
    const openBtn = document.getElementById('openHadithBtn');
    const openLabel = document.getElementById('openHadithLabel');
    if (!arEl || !enEl || !srcEl || !h) return;

    if (h.arabicText) {
      arEl.textContent = h.arabicText;
      arEl.style.display = '';
    } else {
      arEl.textContent = '';
      arEl.style.display = 'none';
    }
    enEl.textContent = quoteText(h.englishText);
    srcEl.textContent = 'Source: ' + h.ref;
    if (badgeEl) badgeEl.textContent = h.badge || 'al-Kafi';
    activeHadithId = h.id != null ? String(h.id) : null;
    if (openBtn && h.href) openBtn.href = h.href;
    if (openLabel) openLabel.textContent = h.label || (activeHadithId ? 'Read this hadith' : 'Browse al-Kafi');
  }

  // Ensure clicking the daily hadith link also stores targetHadithId for instant scroll + modal open
  const openHadithBtn = document.getElementById('openHadithBtn');
  if (openHadithBtn) {
    openHadithBtn.addEventListener('click', () => {
      if (activeHadithId) {
        try { sessionStorage.setItem('targetHadithId', activeHadithId); } catch (_) {}
      }
    });
  }

  async function loadDailyHadith() {
    const cache = parseJSON(safeGet(HADITH_CACHE_KEY));
    if (cache && cache.date === todayKey() && cache.hadith && cache.hadith.englishText && cache.hadith.href) {
      renderHadith(cache.hadith);
      return;
    }

    renderHadith(FALLBACK_HADITH);
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), 16000) : null;

    try {
      const [slugMap, res] = await Promise.all([
        loadBookSlugMap(),
        fetch(HADITH_URL, controller ? { signal: controller.signal } : {})
      ]);
      if (!res.ok) throw new Error('Hadith fetch failed');
      const data = await res.json();
      if (!Array.isArray(data) || !data.length) throw new Error('Invalid hadith data');

      const base = dailyIndex(data.length);
      let chosen = null;
      let chosenUrl = null;

      // Scan from today's deterministic seed to find a concise narration with a verified exact local link
      for (let i = 0; i < 300; i++) {
        const candidate = data[(base + i) % data.length];
        if (!candidate) continue;
        const englishCandidate = cleanText(candidate.thaqalaynMatn || candidate.englishText);
        if (!englishCandidate || englishCandidate.length < 25 || englishCandidate.length > 620) continue;
        const url = buildExactHadithUrl(candidate, slugMap);
        if (url) {
          chosen = candidate;
          chosenUrl = url;
          break;
        }
      }

      // Widen length constraint if needed
      if (!chosen) {
        for (let i = 0; i < data.length; i++) {
          const candidate = data[(base + i) % data.length];
          if (!candidate) continue;
          const englishCandidate = cleanText(candidate.thaqalaynMatn || candidate.englishText);
          if (!englishCandidate) continue;
          const url = buildExactHadithUrl(candidate, slugMap);
          if (url) {
            chosen = candidate;
            chosenUrl = url;
            break;
          }
        }
      }

      if (!chosen || !chosenUrl) return;

      const english = cleanText(chosen.thaqalaynMatn) || cleanText(chosen.englishText);
      const arabic = cleanText(chosen.arabicText);
      const refParts = [];
      if (chosen.book) refParts.push(chosen.book);
      if (chosen.volume) refParts.push('Vol ' + chosen.volume);
      if (chosen.category) refParts.push(chosen.category);
      if (chosen.chapterInCategoryId != null) refParts.push('Ch ' + chosen.chapterInCategoryId);
      if (chosen.id != null) refParts.push('#' + chosen.id);

      const hadith = {
        arabicText: arabic && arabic.length < 700 ? arabic : '',
        englishText: english,
        ref: refParts.length ? refParts.join(' \u00B7 ') : 'al-Kafi',
        badge: chosen.book || 'al-Kafi',
        href: chosenUrl,
        id: chosen.id != null ? String(chosen.id) : null,
        label: 'Read this hadith'
      };
      renderHadith(hadith);
      safeSet(HADITH_CACHE_KEY, JSON.stringify({ date: todayKey(), hadith }));
    } catch (_) {
      // Keep verified fallback visible
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  // ═══════════════════════════════════════════════════════════════
  // 4. INIT
  // ═══════════════════════════════════════════════════════════════
  renderStreakUI();
  loadContinueReading();
  loadDailyAyah();
  bindAyahAudio();
  loadDailyHadith();

  const dailyDateLabel = document.getElementById('dailyDateLabel');
  if (dailyDateLabel) {
    dailyDateLabel.textContent = new Date().toLocaleDateString('en-GB', {
      weekday: 'long', year: 'numeric', month: 'long', day: 'numeric'
    });
  }
})();
