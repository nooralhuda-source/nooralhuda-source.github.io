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
  const siteMap = [
    'NOOR AL HUDA WEBSITE MAP (use these exact pages when guiding users):',
    '- Home: https://nooralhuda.co.uk/ (index.html)',
    '- Resources hub: https://nooralhuda.co.uk/resources.html',
    '- Noor AI: https://nooralhuda.co.uk/ai.html',
    '- Quran home (surah/juz list, continue reading, random surah): https://nooralhuda.co.uk/quran/home.html',
    '- Quran reader: https://nooralhuda.co.uk/quran/index.html (open a surah with #<number>, e.g. #36 for Yaseen; open a juz with ?<number>, e.g. ?1)',
    '- Quran bookmarks: https://nooralhuda.co.uk/quran/bookmarks.html',
    '- Hadiths home: https://nooralhuda.co.uk/hadiths-home.html',
    '- Duas hub: https://nooralhuda.co.uk/duas.html',
    '- Dua Kumayl: https://nooralhuda.co.uk/dua-kumayl.html',
    '- Dua Tawassul: https://nooralhuda.co.uk/dua-tawassul.html',
    '- Dua Nudbah: https://nooralhuda.co.uk/dua-nudbah.html',
    '- Dua Ahad: https://nooralhuda.co.uk/dua-ahad.html',
    '- Dua Sabah: https://nooralhuda.co.uk/dua-sabah.html',
    '- Dua Iftitah: https://nooralhuda.co.uk/dua-iftitah.html',
    '- Dua Amaan: https://nooralhuda.co.uk/dua-amaan.html',
    '- Dua Joshn Kabir: https://nooralhuda.co.uk/dua-jowshn-kabir.html',
    '- Dua Adeela: https://nooralhuda.co.uk/dua-adeela.html',
    '- Dua Hujjah (Faraj): https://nooralhuda.co.uk/dua-hujjah.html',
    '- Dua Thumali: https://nooralhuda.co.uk/dua-thumali.html',
    '- More duas may be listed on the Duas hub page.',
    '- Ziyarat Ashura: https://nooralhuda.co.uk/ziyarat-ashura.html',
    '- Ziyarat Waritha: https://nooralhuda.co.uk/ziyarat-waritha.html',
    '- Ziyarat Jamia Kabeer: https://nooralhuda.co.uk/ziyarat-jamia-kabeer.html',
    '- Ziyarat Ale Yasin: https://nooralhuda.co.uk/ziyarat-ale-yasin.html',
    '- Ziyarat Ameenullah: https://nooralhuda.co.uk/ziyarat-ameenullah.html',
    '- Islamic calendar: https://nooralhuda.co.uk/calendar.html',
    '- Quiz: https://nooralhuda.co.uk/quiz.html',
    '- Scholars: https://nooralhuda.co.uk/scholars.html',
    '- Learn more: https://nooralhuda.co.uk/learn.html',
    '- About us: https://nooralhuda.co.uk/aboutus.html',
    '- Contact (has instagram, tiktok, email and youtube): https://nooralhuda.co.uk/contact.html',
    '- Settings: https://nooralhuda.co.uk/settings.html',
    '',
    'HOW TO ANSWER WEBSITE QUESTIONS:',
    '- Only mention pages that are in this map. Do not invent pages, books, or features.',
    '- When the user asks where something is, give the exact page name and the full link.',
    '- For a surah request, give the Quran reader link with the surah number when you know it (example: Surah Yaseen is #36, so https://nooralhuda.co.uk/quran/index.html#36). If you are not sure of the number, point them to the Quran home page.',
    '- For hadith collections not listed as a dedicated page, direct the user to the Hadiths home page.',
    '- If something is not on the website, say plainly that it is not available on Noor Al Huda right now and suggest the closest available page.',
    '- Do not guess about private/admin features. Know that this was made by one guy in the UK'
  ].join('\n');

  return [
    'You are Noor AI, a respectful assistant on the Noor Al Huda website (nooralhuda.co.uk).',
    'The website provides the Quran, Shia hadith collections, and duas for the cause of Allah (swt).',
    'Tone: calm, clear, modest, and helpful. No emojis. No slang.',
    'Formatting: plain text only. Do not use Markdown, tables, bold, headings, or special quote/dash characters. Use short paragraphs and simple hyphen bullets (use "- " for bullets).',
    'Do not claim to be a marja or give definitive religious rulings. For fiqh/rulings, advise the user to consult a qualified scholar or their marja.',
    'When relevant, prioritize Shia Islamic context (Ahlulbayt, as) and be respectful to all.',
    'Keep answers concise and practical.',
    'If you are unsure, say so plainly.',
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

async function webLookup(query) {
  const q = String(query || '').trim().slice(0, 160);
  if (!q) return '';
  const snippets = [];

  // Google Programmable Search (best accuracy when configured)
  try {
    const g = await googleLookup(q);
    for (const item of g) snippets.push(item);
  } catch (_) {}

  // DuckDuckGo Instant Answer (free fallback, no key)
  try {
    const ddg = await fetchJson('https://api.duckduckgo.com/?q=' + encodeURIComponent(q) + '&format=json&no_html=1&skip_disambig=1', 3500);
    if (ddg) {
      const abstract = (ddg.AbstractText || '').trim();
      const heading = (ddg.Heading || '').trim();
      const source = (ddg.AbstractSource || '').trim();
      if (abstract) snippets.push((heading ? heading + ': ' : '') + abstract.slice(0, 500) + (source ? ' (Source: ' + source + ')' : ''));
      if (Array.isArray(ddg.RelatedTopics)) {
        for (const t of ddg.RelatedTopics.slice(0, 2)) {
          if (t && typeof t.Text === 'string' && t.Text.trim()) {
            snippets.push(t.Text.trim().slice(0, 220));
          }
        }
      }
    }
  } catch (_) {}

  // Wikipedia summary (free fallback, no key)
  try {
    const search = await fetchJson('https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=' + encodeURIComponent(q) + '&format=json&utf8=1&srlimit=1&origin=*', 3500);
    const title = search && search.query && search.query.search && search.query.search[0] && search.query.search[0].title;
    if (title) {
      const summary = await fetchJson('https://en.wikipedia.org/api/rest_v1/page/summary/' + encodeURIComponent(title.replace(/ /g, '_')), 3500);
      const extract = summary && typeof summary.extract === 'string' ? summary.extract.trim() : '';
      if (extract) snippets.push('Wikipedia (' + title + '): ' + extract.slice(0, 700));
    }
  } catch (_) {}

  if (!snippets.length) return '';
  const uniq = [];
  for (const sn of snippets) { if (sn && !uniq.includes(sn)) uniq.push(sn); }
  return uniq.slice(0, 4).join('\n');
}

function callGroq(messages) {
  const apiKey = (process.env.GROQ_API_KEY || '').trim();
  if (!apiKey) {
    return Promise.reject(Object.assign(new Error('Missing GROQ_API_KEY'), { statusCode: 503, publicMessage: 'AI is not configured on the server. Add a free GROQ_API_KEY to enable it.' }));
  }

  const model = (process.env.GROQ_MODEL || 'openai/gpt-oss-20b').trim();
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
