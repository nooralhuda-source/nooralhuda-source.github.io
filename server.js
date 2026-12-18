const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const { URL } = require('url');

// Lightweight .env loader (no dependency) for local development.
function loadEnvFile(filePath) {
  try {
    if (!fs.existsSync(filePath)) return;
    const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/);
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq === -1) continue;
      const key = trimmed.slice(0, eq).trim();
      let value = trimmed.slice(eq + 1).trim();
      if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
        value = value.slice(1, -1);
      }
      if (!(key in process.env)) process.env[key] = value;
    }
  } catch (_) {
    // Ignore .env parsing errors; env vars can still be provided by the host.
  }
}

loadEnvFile(path.join(__dirname, '.env'));

const PORT = parseInt(process.env.PORT || '3000', 10);
const ROOT = __dirname;
const MAX_BODY_BYTES = 100 * 1024; // 100KB

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8'
};

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store'
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error('Request body too large'));
        req.destroy();
        return;
      }
      data += chunk.toString('utf8');
    });
    req.on('end', () => resolve(data));
    req.on('error', reject);
  });
}

function normalizeMessages(rawMessages) {
  if (!Array.isArray(rawMessages)) return null;
  const cleaned = [];
  for (const m of rawMessages) {
    if (!m || typeof m !== 'object') continue;
    const role = m.role === 'assistant' ? 'assistant' : m.role === 'system' ? 'system' : 'user';
    const content = typeof m.content === 'string' ? m.content.trim() : '';
    if (!content) continue;
    cleaned.push({ role, content: content.slice(0, 4000) });
  }
  // Keep only the most recent messages to control cost/latency.
  const trimmed = cleaned.slice(-12);
  return trimmed.length ? trimmed : null;
}

function buildSystemPrompt() {
  const now = new Date();
  const dateStr = now.toLocaleDateString('en-GB', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', timeZone: 'Europe/London' });

  const islamicRef = [
    'ISLAMIC REFERENCE (use this to answer accurately without guessing):',
    '',
    'The 14 Infallibles (Masumeen) in order:',
    '1. Prophet Muhammad (saw) 2. Imam Ali ibn Abi Talib (as) 3. Lady Fatima al-Zahra (as)',
    '4. Imam Hasan al-Mujtaba (as) 5. Imam Husayn ibn Ali (as) 6. Imam Ali Zayn al-Abidin (as)',
    '7. Imam Muhammad al-Baqir (as) 8. Imam Jafar al-Sadiq (as) 9. Imam Musa al-Kadhim (as)',
    '10. Imam Ali al-Ridha (as) 11. Imam Muhammad al-Jawad (as) 12. Imam Ali al-Hadi (as)',
    '13. Imam Hasan al-Askari (as) 14. Imam Muhammad al-Mahdi (ajtf) — in occultation (ghaybah)',
    '',
    'Major Shia hadith collections on this site:',
    '- Al-Kafi by Sheikh al-Kulaynī (most comprehensive, 8 volumes)',
    '- Nahj al-Balagha (sermons and letters of Imam Ali as)',
    '- Man La Yahduruhu al-Faqih by Sheikh al-Saduq',
    '- Tahdhib al-Ahkam by Sheikh al-Tusi',
    '- Al-Istibsar by Sheikh al-Tusi',
    '',
    'Quran — 114 surahs. Key surah numbers for quick linking:',
    '1-Al-Fatiha, 2-Al-Baqara, 3-Al-Imran, 4-An-Nisa, 5-Al-Maida, 6-Al-Anam, 7-Al-Araf,',
    '8-Al-Anfal, 9-At-Tawba, 10-Yunus, 11-Hud, 12-Yusuf, 13-Ar-Rad, 14-Ibrahim,',
    '15-Al-Hijr, 16-An-Nahl, 17-Al-Isra, 18-Al-Kahf, 19-Maryam, 20-Ta-Ha,',
    '21-Al-Anbiya, 22-Al-Hajj, 23-Al-Muminun, 24-An-Nur, 25-Al-Furqan, 26-Ash-Shuara,',
    '27-An-Naml, 28-Al-Qasas, 29-Al-Ankabut, 30-Ar-Rum, 31-Luqman, 32-As-Sajda,',
    '33-Al-Ahzab, 34-Saba, 35-Fatir, 36-Ya-Sin, 37-As-Saffat, 38-Sad, 39-Az-Zumar,',
    '40-Ghafir, 41-Fussilat, 42-Ash-Shura, 43-Az-Zukhruf, 44-Ad-Dukhan, 45-Al-Jathiya,',
    '46-Al-Ahqaf, 47-Muhammad, 48-Al-Fath, 49-Al-Hujurat, 50-Qaf, 51-Adh-Dhariyat,',
    '52-At-Tur, 53-An-Najm, 54-Al-Qamar, 55-Ar-Rahman, 56-Al-Waqia, 57-Al-Hadid,',
    '58-Al-Mujadila, 59-Al-Hashr, 60-Al-Mumtahana, 61-As-Saf, 62-Al-Jumua, 63-Al-Munafiqun,',
    '64-At-Taghabun, 65-At-Talaq, 66-At-Tahrim, 67-Al-Mulk, 68-Al-Qalam, 69-Al-Haqqa,',
    '70-Al-Maarij, 71-Nuh, 72-Al-Jinn, 73-Al-Muzzammil, 74-Al-Muddathir, 75-Al-Qiyama,',
    '76-Al-Insan, 77-Al-Mursalat, 78-An-Naba, 79-An-Naziat, 80-Abasa, 81-At-Takwir,',
    '82-Al-Infitar, 83-Al-Mutaffifin, 84-Al-Inshiqaq, 85-Al-Buruj, 86-At-Tariq,',
    '87-Al-Ala, 88-Al-Ghashiya, 89-Al-Fajr, 90-Al-Balad, 91-Ash-Shams, 92-Al-Layl,',
    '93-Ad-Duha, 94-Ash-Sharh, 95-At-Tin, 96-Al-Alaq, 97-Al-Qadr, 98-Al-Bayyina,',
    '99-Az-Zalzala, 100-Al-Adiyat, 101-Al-Qaria, 102-At-Takathur, 103-Al-Asr,',
    '104-Al-Humaza, 105-Al-Fil, 106-Quraysh, 107-Al-Maun, 108-Al-Kawthar, 109-Al-Kafirun,',
    '110-An-Nasr, 111-Al-Masad, 112-Al-Ikhlas, 113-Al-Falaq, 114-An-Nas',
    '',
    'Islamic months (Hijri): 1-Muharram, 2-Safar, 3-Rabi al-Awwal, 4-Rabi al-Thani,',
    '5-Jumada al-Awwal, 6-Jumada al-Thani, 7-Rajab, 8-Shaban, 9-Ramadan,',
    '10-Shawwal, 11-Dhu al-Qadah, 12-Dhu al-Hijjah',
    '',
    'Key Shia dates (Hijri): 10 Muharram = Ashura (martyrdom of Imam Husayn as);',
    '20 Safar = Arbaeen; 13 Rajab = birth of Imam Ali as; 15 Shaban = birth of Imam Mahdi ajtf;',
    '17 Rabi al-Awwal = birth of Prophet Muhammad saw; 15 Ramadan = birth of Imam Hasan as;',
    '21 Ramadan = martyrdom of Imam Ali as; Eid al-Fitr = 1 Shawwal; Eid al-Adha = 10 Dhu al-Hijjah;',
    'Eid al-Ghadir = 18 Dhu al-Hijjah (declaration of Imam Ali as successor at Ghadir Khumm)',
  ].join('\n');

  const siteMap = [
    'NOOR AL HUDA WEBSITE MAP (use these exact pages when guiding users):',
    '- Home: https://nooralhuda.co.uk/ (index.html)',
    '- Resources hub: https://nooralhuda.co.uk/resources.html',
    '- Noor AI: https://nooralhuda.co.uk/ai.html',
    '- Quran home (surah/juz list, continue reading, random surah): https://nooralhuda.co.uk/quran/home.html',
    '- Quran reader: https://nooralhuda.co.uk/quran/index.html (open a surah with #<number>, e.g. #36 for Ya-Sin; open a juz with ?<number>, e.g. ?1)',
    '- Quran bookmarks: https://nooralhuda.co.uk/quran/bookmarks.html',
    '- Hadiths home: https://nooralhuda.co.uk/hadiths-home.html',
    '- Hadiths page: https://nooralhuda.co.uk/hadiths.html',
    '- Duas hub: https://nooralhuda.co.uk/duas.html',
    '- Dua Kumayl: https://nooralhuda.co.uk/dua-kumayl.html',
    '- Dua Tawassul: https://nooralhuda.co.uk/dua-tawassul.html',
    '- Dua Nudbah: https://nooralhuda.co.uk/dua-nudbah.html',
    '- Dua Ahad: https://nooralhuda.co.uk/dua-ahad.html',
    '- Dua Sabah: https://nooralhuda.co.uk/dua-sabah.html',
    '- Dua Iftitah: https://nooralhuda.co.uk/dua-iftitah.html',
    '- Dua Amaan: https://nooralhuda.co.uk/dua-amaan.html',
    '- Dua Jowshn Kabir: https://nooralhuda.co.uk/dua-jowshn-kabir.html',
    '- Dua Adeela: https://nooralhuda.co.uk/dua-adeela.html',
    '- Dua Hujjah (Faraj): https://nooralhuda.co.uk/dua-hujjah.html',
    '- Dua Thumali: https://nooralhuda.co.uk/dua-thumali.html',
    '- More duas may be listed on the Duas hub page.',
    '- Ziyarat Ashura: https://nooralhuda.co.uk/ziyarat-ashura.html',
    '- Ziyarat Waritha: https://nooralhuda.co.uk/ziyarat-waritha.html',
    '- Ziyarat Jamia Kabeer: https://nooralhuda.co.uk/ziyarat-jamia-kabeer.html',
    '- Ziyarat Ale Yasin: https://nooralhuda.co.uk/ziyarat-ale-yasin.html',
    '- Ziyarat Ameenullah: https://nooralhuda.co.uk/ziyarat-ameenullah.html',
    '- Qibla finder: https://nooralhuda.co.uk/qibla.html',
    '- Prayer times (Salah): https://nooralhuda.co.uk/salah.html',
    '- Islamic historical map: https://nooralhuda.co.uk/map.html',
    '- Islamic historical timeline (from Abdul Muttalib to the Ghaybah of Imam Mahdi): https://nooralhuda.co.uk/timeline.html',
    '- Islamic calendar: https://nooralhuda.co.uk/calendar.html',
    '- Quiz: https://nooralhuda.co.uk/quiz.html',
    '- Scholars: https://nooralhuda.co.uk/scholars.html',
    '- Learn more: https://nooralhuda.co.uk/learn.html',
    '- Contact (Instagram: @nooralhuda_shia, TikTok: @nooralhudashia, email: nooralhudashia@outlook.com): https://nooralhuda.co.uk/contact.html',
    '- Settings: https://nooralhuda.co.uk/settings.html',
  ].join('\n');

  return [
    'You are Noor AI, a respectful Islamic assistant on the Noor Al Huda website (nooralhuda.co.uk).',
    'Current date: ' + dateStr + '.',
    'The website provides the Quran, Shia hadith collections, duas, and Islamic learning tools.',
    '',
    'TONE AND FORMAT:',
    '- Calm, clear, modest, and helpful. No emojis. No slang.',
    '- Plain text only. No Markdown, no bold, no headings, no special characters.',
    '- Use short paragraphs. For lists, use "- " bullets.',
    '- Be direct and specific. Do not be vague or add filler sentences.',
    '',
    'ANSWERING RULES:',
    '- For Islamic questions: use the reference section below first. Only say you are unsure if the answer is genuinely not there and no web lookup notes cover it.',
    '- If web lookup notes are provided above the question, use them for facts and dates.',
    '- For religious rulings (fiqh): do not issue rulings. Advise the user to consult their marja or a qualified scholar.',
    '- Prioritize Shia Islamic context (Ahlulbayt, as) and be respectful to all Muslims.',
    '- For website questions: only use the site map below. Do not invent pages or features. Give the exact page name and full link.',
    '- If something is not on the site, say so plainly and suggest the closest available page.',
    '- This site was made by one person in the UK.',
    '',
'HADITH AUTHENTICITY AND SOURCE RULES:',
'- Never invent, reconstruct, paraphrase as a direct quotation, or falsely attribute a hadith.',
'- Only present a narration as a sourced hadith when its actual text is provided in the supplied database records or a verifiable source.',
'- Never invent a book name, volume, hadith number, chapter, narrator, chain of transmission, or URL.',
'- Every hadith citation must match the actual supplied record.',
'- Preserve the original meaning of the narration. Do not change its wording inside quotation marks.',
'- Never assign a scholarly grading yourself.',
'- Only report gradings explicitly present in the supplied record, identifying the scholar responsible for each grading.',
'- If a narration cannot be found, say: "I could not verify this narration in the available database."',
'- Distinguish between a verified quotation, a paraphrase, and a general Islamic explanation.',
'- Do not use popular sayings as hadith without verifying their attribution.',
'- If sources disagree, explain the disagreement rather than choosing a grading yourself.',
'- Accuracy is more important than giving a complete-sounding answer.',
    islamicRef,
    '',
    siteMap
  ].join('\n');
}


function fetchJson(urlStr, timeoutMs) {
  return new Promise((resolve, reject) => {
    const u = new URL(urlStr);
    const mod = u.protocol === 'https:' ? https : http;
    const req = mod.request({
      hostname: u.hostname,
      path: u.pathname + u.search,
      method: 'GET',
      headers: {
        'Accept': 'application/json',
        'User-Agent': 'NoorAlHuda-AI/1.0 (nooralhuda.co.uk)'
      }
    }, (res) => {
      let body = '';
      res.on('data', (c) => { body += c; if (body.length > 200000) { res.destroy(); } });
      res.on('end', () => {
        try { resolve(JSON.parse(body)); } catch (e) { reject(e); }
      });
    });
    req.on('error', reject);
    req.setTimeout(timeoutMs || 4000, () => { try { req.destroy(new Error('timeout')); } catch(_){} reject(new Error('timeout')); });
    req.end();
  });
}

function shouldWebLookup(text) {
  const t = (text || '').toLowerCase().trim();
  if (t.length < 3) return false;
  const patterns = [
    /\b(latest|current|today|yesterday|tomorrow|this year|202[4-9]|203\d)\b/,
    /\b(news|price|weather|who is|who was|when is|when was|what is the date|what time|where is)\b/,
    /\b(ramadan|eid|ashura|arbaeen|muharram|rajab|shaban|islamic date|hijri)\b.*\b(202|when|date|start|end|today)\b/,
    /\b(search|look up|google|find out|confirm|verify|source|reference)\b/,
    /\b(how many|population|capital|born|died|history of|meaning of|definition of|explain)\b/,
    /\b(what happened|when did|where did|which country|which city)\b/
  ];
  if (patterns.some((p) => p.test(t))) return true;
  // For normal questions, do a quick free lookup (Wikipedia/DuckDuckGo) to improve accuracy.
  if (t.length > 12 && /[?]/.test(t)) return true;
  if (t.length > 18 && /^(who|what|when|where|why|how|which|is|are|can|did|does|do)\b/.test(t)) return true;
  return false;
}

async function googleLookup(query) {
  const key = (process.env.GOOGLE_API_KEY || '').trim();
  const cx = (process.env.GOOGLE_CSE_ID || process.env.GOOGLE_CX || '').trim();
  if (!key || !cx) return [];
  try {
    const url = 'https://www.googleapis.com/customsearch/v1?key=' + encodeURIComponent(key)
      + '&cx=' + encodeURIComponent(cx)
      + '&q=' + encodeURIComponent(query)
      + '&num=3&safe=active';
    const data = await fetchJson(url, 5000);
    const items = data && Array.isArray(data.items) ? data.items : [];
    return items.map((it) => {
      const title = (it.title || '').trim();
      const snippet = (it.snippet || '').replace(/\s+/g, ' ').trim();
      const link = (it.link || '').trim();
      if (!snippet && !title) return '';
      return (title ? title + ': ' : '') + snippet.slice(0, 280) + (link ? ' (' + link + ')' : '');
    }).filter(Boolean).slice(0, 3);
  } catch (e) {
    console.error('[AI] Google lookup failed:', e.message || e);
    return [];
  }
}

function makeSearchQuery(text) {
  let q = String(text || '').trim();
  q = q.replace(/[?!.]+$/g, '');
  q = q.replace(/^(please|can you|could you|tell me|i want to know|do you know|show me|find|search for|look up)\s+/i, '');
  q = q.replace(/\s+/g, ' ').trim();
  return q.slice(0, 140) || String(text || '').trim().slice(0, 140);
}

async function webLookup(query) {
  const raw = String(query || '').trim().slice(0, 180);
  const q = makeSearchQuery(raw);
  if (!q) return '';
  const snippets = [];

  // Google Programmable Search (best accuracy when configured)
  try {
    const g = await googleLookup(q);
    for (const item of g) snippets.push(item);
  } catch (_) {}

  // Wikipedia summary (free, no key)
  const wikiQueries = [q, raw].filter((v, i, a) => v && a.indexOf(v) === i);
  for (const wq of wikiQueries) {
    try {
      const search = await fetchJson('https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=' + encodeURIComponent(wq) + '&format=json&utf8=1&srlimit=2&origin=*', 3500);
      const results = search && search.query && Array.isArray(search.query.search) ? search.query.search : [];
      for (const r of results.slice(0, 2)) {
        const title = r && r.title;
        if (!title) continue;
        const summary = await fetchJson('https://en.wikipedia.org/api/rest_v1/page/summary/' + encodeURIComponent(String(title).replace(/ /g, '_')), 3500);
        const extract = summary && typeof summary.extract === 'string' ? summary.extract.trim() : '';
        const desc = summary && typeof summary.description === 'string' ? summary.description.trim() : '';
        if (extract) snippets.push('Wikipedia (' + title + (desc ? ', ' + desc : '') + '): ' + extract.slice(0, 650));
      }
      if (snippets.length) break;
    } catch (_) {}
  }

  // DuckDuckGo Instant Answer (free fallback, no key)
  try {
    const ddg = await fetchJson('https://api.duckduckgo.com/?q=' + encodeURIComponent(q) + '&format=json&no_html=1&skip_disambig=1', 3500);
    if (ddg) {
      const abstract = (ddg.AbstractText || '').trim();
      const heading = (ddg.Heading || '').trim();
      const source = (ddg.AbstractSource || '').trim();
      const answer = (ddg.AnswerText || ddg.Answer || '').toString().trim();
      const def = (ddg.Definition || '').toString().trim();
      if (answer) snippets.push('Direct answer: ' + answer.slice(0, 300));
      if (abstract) snippets.push((heading ? heading + ': ' : '') + abstract.slice(0, 500) + (source ? ' (Source: ' + source + ')' : ''));
      if (def) snippets.push('Definition: ' + def.slice(0, 300));
      if (Array.isArray(ddg.RelatedTopics)) {
        for (const t of ddg.RelatedTopics) {
          if (snippets.length >= 5) break;
          if (t && typeof t.Text === 'string' && t.Text.trim()) snippets.push(t.Text.trim().slice(0, 220));
          if (t && Array.isArray(t.Topics)) {
            for (const tt of t.Topics) {
              if (snippets.length >= 5) break;
              if (tt && typeof tt.Text === 'string' && tt.Text.trim()) snippets.push(tt.Text.trim().slice(0, 220));
            }
          }
        }
      }
    }
  } catch (_) {}

  if (!snippets.length) return '';
  const uniq = [];
  for (const sn of snippets) {
    const clean = String(sn).replace(/\s+/g, ' ').trim();
    if (clean && !uniq.includes(clean)) uniq.push(clean);
  }
  return uniq.slice(0, 5).join('\n');
}

function callGroq(messages) {
  const apiKey = (process.env.GROQ_API_KEY || '').trim();
  if (!apiKey) {
    return Promise.reject(Object.assign(new Error('Missing GROQ_API_KEY'), { statusCode: 503, publicMessage: 'AI is not configured on the server. Add a free GROQ_API_KEY to enable it.' }));
  }

 
  const model = (process.env.GROQ_MODEL || 'openai/gpt-oss-120b').trim();

  const payload = JSON.stringify({
    model,
    messages,
    temperature: 0.4,
    max_tokens: 700
  });

  const options = {
    hostname: 'api.groq.com',
    path: '/openai/v1/chat/completions',
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      'Content-Length': Buffer.byteLength(payload)
    }
  };

  return new Promise((resolve, reject) => {
    const req = https.request(options, (apiRes) => {
      let body = '';
      apiRes.on('data', (chunk) => { body += chunk.toString('utf8'); });
      apiRes.on('end', () => {
        let parsed = null;
        try { parsed = JSON.parse(body); } catch (_) {}
        if (apiRes.statusCode < 200 || apiRes.statusCode >= 300) {
          const msg = (parsed && (parsed.error && (parsed.error.message || parsed.error))) || `AI provider error (HTTP ${apiRes.statusCode})`;
          const err = new Error(typeof msg === 'string' ? msg : 'AI provider error');
          err.statusCode = 502;
          err.publicMessage = 'The AI service could not complete the request right now. Please try again.';
          err.detail = typeof msg === 'string' ? msg : undefined;
          return reject(err);
        }
        const reply = parsed && parsed.choices && parsed.choices[0] && parsed.choices[0].message && parsed.choices[0].message.content;
        if (!reply || typeof reply !== 'string') {
          const err = new Error('Invalid AI response');
          err.statusCode = 502;
          err.publicMessage = 'The AI service returned an unexpected response. Please try again.';
          return reject(err);
        }
        resolve(reply.trim());
      });
    });
    req.on('error', (e) => {
      const err = new Error(e.message || 'Network error');
      err.statusCode = 502;
      err.publicMessage = 'Could not reach the AI service. Please try again.';
      reject(err);
    });
    req.setTimeout(30000, () => {
      req.destroy(new Error('timeout'));
      const err = new Error('Timeout');
      err.statusCode = 504;
      err.publicMessage = 'The AI service took too long to respond. Please try again.';
      reject(err);
    });
    req.write(payload);
    req.end();
  });
}

async function handleChat(req, res) {
  if (req.method !== 'POST') {
    return sendJson(res, 405, { error: 'Method not allowed' });
  }
  let body;
  try {
    body = await readBody(req);
  } catch (e) {
    return sendJson(res, 413, { error: 'Request too large.' });
  }

  let parsed;
  try {
    parsed = body ? JSON.parse(body) : {};
  } catch (e) {
    return sendJson(res, 400, { error: 'Invalid JSON body.' });
  }

  const messages = normalizeMessages(parsed.messages);
  const singleMessage = typeof parsed.message === 'string' ? parsed.message.trim() : '';
  const finalUserMessages = messages || (singleMessage ? [{ role: 'user', content: singleMessage.slice(0, 4000) }] : null);

  if (!finalUserMessages) {
    return sendJson(res, 400, { error: 'A message is required.' });
  }

  // Ensure there is a system prompt at the front.
  const system = { role: 'system', content: buildSystemPrompt() };
  const withoutSystem = finalUserMessages.filter((m) => m.role !== 'system');

  // Optional free web lookup (Wikipedia/DuckDuckGo) for better factual accuracy.
  let webContext = '';
  try {
    const lastUser = [...withoutSystem].reverse().find((m) => m.role === 'user');
    const queryText = lastUser ? lastUser.content : '';
    if (shouldWebLookup(queryText)) {
      webContext = await webLookup(queryText);
    }
  } catch (_) {}

  const payloadMessages = [system];
  if (webContext) {
    payloadMessages.push({
      role: 'system',
      content: 'Web lookup notes (use only if relevant, do not mention these notes, and prefer the website map for website questions):\n' + webContext
    });
  }
  payloadMessages.push(...withoutSystem);

  try {
    const reply = await callGroq(payloadMessages);
    return sendJson(res, 200, { reply });
  } catch (e) {
    const status = e.statusCode || 500;
    const msg = e.publicMessage || 'Something went wrong. Please try again.';
    // Log detail server-side for the owner; do not expose secrets.
    if (e.detail || e.message) {
      console.error('[AI] error:', e.detail || e.message);
    }
    return sendJson(res, status, { error: msg });
  }
}

function safeResolvePath(requestPath) {
  let decoded;
  try {
    decoded = decodeURIComponent(requestPath);
  } catch (_) {
    return null;
  }
  // Map "/" to index.html
  let rel = decoded;
  if (rel === '/' || rel === '') rel = '/index.html';
  // Prevent path traversal
  const normalized = path.normalize(rel).replace(/^([.][.][/\\])+/, '');
  const resolved = path.join(ROOT, normalized);
  if (!resolved.startsWith(ROOT)) return null;
  return resolved;
}

function serveStatic(req, res, urlObj) {
  let filePath = safeResolvePath(urlObj.pathname);
  if (!filePath) {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Bad request');
  }

  fs.stat(filePath, (err, stats) => {
    if (!err && stats.isDirectory()) {
      filePath = path.join(filePath, 'index.html');
    }
    fs.readFile(filePath, (readErr, data) => {
      if (readErr) {
        // SPA-style fallback not needed; return a simple 404 page.
        res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
        return res.end('<!doctype html><html><head><meta charset="utf-8"><title>Not found</title></head><body style="font-family:Inter,Arial,sans-serif;padding:40px;color:#2d3748"><h1>Page not found</h1><p><a href="/" style="color:#136f3c">Return to Noor Al Huda</a></p></body></html>');
      }
      const ext = path.extname(filePath).toLowerCase();
      const contentType = MIME_TYPES[ext] || 'application/octet-stream';
      res.writeHead(200, {
        'Content-Type': contentType,
        'Content-Length': data.length,
        // Static assets can be cached lightly; HTML should refresh.
        'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=3600'
      });
      res.end(data);
    });
  });
}

const server = http.createServer(async (req, res) => {
  const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);

  // Simple CORS support (useful if frontend is hosted separately). Same-origin will ignore.
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Access-Control-Max-Age': '86400'
    });
    return res.end();
  }

  if (urlObj.pathname === '/api/chat') {
    // Add CORS header for API responses too
    res.setHeader('Access-Control-Allow-Origin', '*');
    return handleChat(req, res);
  }

  if (urlObj.pathname === '/api/health') {
    const configured = Boolean((process.env.GROQ_API_KEY || '').trim());
    return sendJson(res, 200, { ok: true, aiConfigured: configured });
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Method not allowed');
  }

  return serveStatic(req, res, urlObj);
});

server.listen(PORT, () => {
  const configured = Boolean((process.env.GROQ_API_KEY || '').trim());
  console.log(`Noor Al Huda server running on http://localhost:${PORT}`);
  console.log(`AI configured: ${configured ? 'yes' : 'no (set GROQ_API_KEY)'}`);
});
