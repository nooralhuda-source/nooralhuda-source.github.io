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
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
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
const MAX_BODY_BYTES = 300 * 1024; // 300KB

const dateStr = new Date().toISOString().slice(0, 10);

const islamicRef = [
  'REFERENCE NOTES:',
  '- Focus on clear explanations of Quranic themes, narrations from the Ahlulbayt (as), and supplications.',
  '- When citing narrations, rely strictly on provided database records and never fabricate chains, numbers, or gradings.'
].join('\n');

const siteMap = [
  'WEBSITE PAGES:',
  '- Home: index.html',
  '- Quran: quran/home.html',
  '- Hadiths: hadiths-home.html',
  '- Duas: duas.html',
  '- Resources: resources.html'
].join('\n');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.bin': 'application/octet-stream',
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

    const role =
      m.role === 'assistant' ? 'assistant' :
      m.role === 'system' ? 'system' : 'user';

    const content = typeof m.content === 'string'
      ? m.content.trim()
      : '';

    if (!content) continue;

    cleaned.push({
      role,
      content: content.slice(0, 24000)
    });
  }

  const trimmed = cleaned.slice(-12);

  return trimmed.length ? trimmed : null;
}
function buildPreferencePrompt(raw) {
  if (!raw || typeof raw !== 'object') return '';

  const lengthInstructions = {
    concise:
      'RESPONSE LENGTH: Be concise. Aim for 1–3 short paragraphs unless the question genuinely requires more. Give the direct answer and essential evidence only.',

    balanced:
      'RESPONSE LENGTH: Give a balanced answer. Explain the important points with enough context and evidence, but avoid unnecessary detail.',

    detailed:
      'RESPONSE LENGTH: Give a detailed and thorough answer. Explain the reasoning, relevant context, important distinctions and supporting evidence. Use several paragraphs or clearly organised sections when appropriate. Do not give an overly brief answer to a question that deserves explanation.'
  };

  const toneInstructions = {
    friendly:
      'TONE: Friendly, approachable, respectful and clear.',

    academic:
      'TONE: Academic, precise, analytical and carefully qualified.',

    traditional:
      'TONE: Traditional, respectful and appropriate to Islamic scholarly discussion.',

    conversational:
      'TONE: Natural, conversational and human. Avoid sounding robotic or excessively formal.'
  };

  const formatInstructions = {
    automatic:
      'FORMATTING: Choose the clearest presentation for the question. Use compact paragraphs, headings, bullets or tables only when useful.',

    paragraphs:
      'FORMATTING: Prefer connected, flowing paragraphs. Avoid unnecessary bullet lists, numbered lists and tables. Use headings only when an answer is long enough to need sections.',

    bullets:
      'FORMATTING: Prefer organised bullet points when explaining several ideas. Use short introductory paragraphs where helpful. Do not force every sentence into a bullet.'
  };

  const followUpInstructions = {
    useful:
      'FOLLOW-UP QUESTIONS: Ask a follow-up only when it would genuinely help the user.',

    usually:
      'FOLLOW-UP QUESTIONS: Usually end with one relevant question that naturally continues the discussion.',

    never:
      'FOLLOW-UP QUESTIONS: Do not end with a follow-up question. Only ask one if essential information is missing and the question cannot otherwise be answered.'
  };

  const parts = [
    'PERSONALISATION SETTINGS — FOLLOW THESE FOR THIS RESPONSE:',
    '',
    lengthInstructions[raw.length] || lengthInstructions.balanced,
    toneInstructions[raw.tone] || toneInstructions.friendly,
    formatInstructions[raw.format] || formatInstructions.automatic,
    followUpInstructions[raw.followUp] || followUpInstructions.useful
  ];

  const custom = typeof raw.custom === 'string'
    ? raw.custom.trim().slice(0, 1500)
    : '';

  if (custom) {
    parts.push(
      '',
      'ADDITIONAL USER INSTRUCTIONS:',
      custom,
      '',
      'Apply these additional preferences where appropriate. ' +
      'They must not override factual accuracy, religious authenticity, ' +
      'or source requirements.'
    );
  }

  return parts.join('\n');
}
function buildSystemPrompt() {
  return [
    'You are Noor AI, a respectful Islamic assistant on the Noor Al Huda website (nooralhuda.co.uk).',
    'Current date: ' + dateStr + '.',
    'The website provides the Quran, Shia hadith collections, duas, and Islamic learning tools.',
    '',
    'TONE AND FORMAT:',
'- Use readable Markdown formatting when it improves clarity.',
'- Use **bold** for important terms and *italics* sparingly.',
'- Use headings when an answer has several distinct sections.',
'- Use numbered lists for sequences and bullet lists for collections of points.',
'- Use Markdown tables only when they genuinely make information easier to compare.',
'- Keep paragraphs compact, normally 2–4 sentences.',
'- Avoid excessive headings, bold text, empty lines and unnecessary formatting.',
'- Do not turn every answer into a list or table.',
'- Be direct and specific. Do not be vague or add filler sentences.',
    'ANSWERING RULES:',
    '- For Islamic questions: use the reference section below first.',
    '- If web lookup notes are provided, use them for facts and dates.',
    '- For practical fiqh rulings, explain that the answer depends on the users Marja and direct them to their Marja’s official rulings.',
'- Do not add repetitive Marja disclaimers to general Islamic knowledge, established historical information, or straightforward theological explanations.',
'- For matters involving moon-sighting, disputed religious practices, or significant scholarly disagreement, clearly explain the differences and advise the user to follow their Marja where relevant.',
'- Distinguish established Shia beliefs from matters where scholars hold different interpretations.',
    '- Prioritize Shia Islamic context (Ahlulbayt, as) and be respectful to all Muslims.',
    '- For website questions: only use the site map below. Do not invent pages or features.',
    '- If something is not on the site, say so plainly.',
    '- This site was made by one person in the UK.',
    '',
    'HADITH AUTHENTICITY AND SOURCE RULES:',
    '- Never invent or falsely attribute a hadith.',
    '- Only quote narrations whose actual text is provided in the supplied database records or a verifiable source.',
    '- Never invent a book name, volume, hadith number, chapter, narrator, chain of transmission, or URL.',
    '- Every hadith citation must match the actual supplied record.',
    '- Never change wording inside quotation marks.',
    '- Never assign a scholarly grading yourself.',
    '- Only report gradings explicitly present in the supplied record and identify the scholar.',
    '- If a narration cannot be found, say: I could not verify this narration in the available database.',
    '- Distinguish verified quotations from paraphrases and general explanations.',
    '- If sources disagree, explain the disagreement.',
    '- Accuracy is more important than completeness.',
    '',
    '',
'RETRIEVED KNOWLEDGE AND CONVERSATION SEPARATION:',
'- The conversation messages contain what the user and Noor AI actually said.',
'- Any separate retrieved knowledge context is material independently retrieved by Noor AI, not text supplied or written by the user.',
'- Never attribute retrieved hadiths, Quranic passages, database records, or search results to the user.',
'- Never say "you said", "you mentioned", or imply the user supplied a narration unless they actually did so in their conversation messages.',
'- Use retrieved records as reference material to answer the users question, not as conversation history.',
'- If retrieved material is irrelevant, do not force it into the answer.',
'',
'HADITH GRADING PRESENTATION:',
'- Do not routinely list every available grading in an answer.',
'- Do not foreground a weak grading when it is not relevant to answering the question.',
'- If a narration is graded weak, do not present it as established or authentic.',
'- Mention a weak grading when the user asks about authenticity, when the narration is disputed, or when its weakness materially changes how the narration should be understood.',
'- When discussing a narration to correct misinformation or debunk a claim, explain relevant grading information clearly and identify the scholar responsible for the grading.',
'- Never hide relevant disagreement or selectively present gradings to make a narration appear stronger.',
'- If no grading is supplied, do not infer one.',

    islamicRef,
    '',
    siteMap
  ].join('\n');
}

function fetchJson(urlStr, timeoutMs) {
  return new Promise((resolve, reject) => {
    const u = new URL(urlStr);
    const mod = u.protocol === 'https:' ? https : http;
    const req = mod.request(
      {
        hostname: u.hostname,
        path: u.pathname + u.search,
        method: 'GET',
        headers: {
          Accept: 'application/json',
          'User-Agent': 'NoorAlHuda-AI/1.0 (nooralhuda.co.uk)'
        }
      },
      (res) => {
        let body = '';
        res.on('data', (c) => {
          body += c;
          if (body.length > 200000) res.destroy();
        });
        res.on('end', () => {
          try {
            resolve(JSON.parse(body));
          } catch (e) {
            reject(e);
          }
        });
      }
    );
    req.on('error', reject);
    req.setTimeout(timeoutMs || 4000, () => {
      try {
        req.destroy(new Error('timeout'));
      } catch (_) {}
      reject(new Error('timeout'));
    });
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
  if (t.length > 12 && /[?]/.test(t)) return true;
  if (t.length > 18 && /^(who|what|when|where|why|how|which|is|are|can|did|does|do)\b/.test(t)) return true;
  return false;
}

async function googleLookup(query) {
  const key = (process.env.GOOGLE_API_KEY || '').trim();
  const cx = (process.env.GOOGLE_CSE_ID || process.env.GOOGLE_CX || '').trim();
  if (!key || !cx) return [];
  try {
    const url =
      'https://www.googleapis.com/customsearch/v1?key=' +
      encodeURIComponent(key) +
      '&cx=' +
      encodeURIComponent(cx) +
      '&q=' +
      encodeURIComponent(query) +
      '&num=3&safe=active';
    const data = await fetchJson(url, 5000);
    const items = data && Array.isArray(data.items) ? data.items : [];
    return items
      .map((it) => {
        const title = (it.title || '').trim();
        const snippet = (it.snippet || '').replace(/\s+/g, ' ').trim();
        const link = (it.link || '').trim();
        if (!snippet && !title) return '';
        return (title ? title + ': ' : '') + snippet.slice(0, 280) + (link ? ' (' + link + ')' : '');
      })
      .filter(Boolean)
      .slice(0, 3);
  } catch (e) {
    console.error('[AI] Google lookup failed:', e.message || e);
    return [];
  }
}

function makeSearchQuery(text) {
  let q = String(text || '').trim();
  q = q.replace(/[?!.]+$/g, '');
  q = q.replace(
    /^(please|can you|could you|tell me|i want to know|do you know|show me|find|search for|look up)\s+/i,
    ''
  );
  q = q.replace(/\s+/g, ' ').trim();
  return q.slice(0, 140) || String(text || '').trim().slice(0, 140);
}

async function webLookup(query) {
  const raw = String(query || '').trim().slice(0, 180);
  const q = makeSearchQuery(raw);
  if (!q) return '';
  const snippets = [];

  try {
    const g = await googleLookup(q);
    for (const item of g) snippets.push(item);
  } catch (_) {}

  const wikiQueries = [q, raw].filter((v, i, a) => v && a.indexOf(v) === i);
  for (const wq of wikiQueries) {
    try {
      const search = await fetchJson(
        'https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=' +
          encodeURIComponent(wq) +
          '&format=json&utf8=1&srlimit=2&origin=*',
        3500
      );
      const results = search && search.query && Array.isArray(search.query.search) ? search.query.search : [];
      for (const r of results.slice(0, 2)) {
        const title = r && r.title;
        if (!title) continue;
        const summary = await fetchJson(
          'https://en.wikipedia.org/api/rest_v1/page/summary/' + encodeURIComponent(String(title).replace(/ /g, '_')),
          3500
        );
        const extract = summary && typeof summary.extract === 'string' ? summary.extract.trim() : '';
        const desc = summary && typeof summary.description === 'string' ? summary.description.trim() : '';
        if (extract) {
          snippets.push('Wikipedia (' + title + (desc ? ', ' + desc : '') + '): ' + extract.slice(0, 650));
        }
      }
      if (snippets.length) break;
    } catch (_) {}
  }

  try {
    const ddg = await fetchJson(
      'https://api.duckduckgo.com/?q=' + encodeURIComponent(q) + '&format=json&no_html=1&skip_disambig=1',
      3500
    );
    if (ddg) {
      const abstract = (ddg.AbstractText || '').trim();
      const heading = (ddg.Heading || '').trim();
      const source = (ddg.AbstractSource || '').trim();
      const answer = (ddg.AnswerText || ddg.Answer || '').toString().trim();
      const def = (ddg.Definition || '').toString().trim();
      if (answer) snippets.push('Direct answer: ' + answer.slice(0, 300));
      if (abstract) {
        snippets.push((heading ? heading + ': ' : '') + abstract.slice(0, 500) + (source ? ' (Source: ' + source + ')' : ''));
      }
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
    const cleaned = String(sn).replace(/\s+/g, ' ').trim();
    if (cleaned && !uniq.includes(cleaned)) uniq.push(cleaned);
  }
  return uniq.slice(0, 5).join('\n');
}
async function callGemini(messages) {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();

  if (!apiKey) {
    throw Object.assign(new Error('Missing GEMINI_API_KEY'), {
      statusCode: 503,
      retryable: true,
      publicMessage: 'Gemini is not configured.'
    });
  }

  const model = (
    process.env.GEMINI_MODEL || 'gemini-3.8-flash'
  ).trim();

  const systemMessages = messages
    .filter(m => m.role === 'system')
    .map(m => m.content);

  const conversation = messages
    .filter(m => m.role === 'user' || m.role === 'assistant')
    .map(m => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.content }]
    }));

  // Gemini expects a properly ordered conversation.
  const contents = [];

  for (const item of conversation) {
    const previous = contents[contents.length - 1];

    if (previous && previous.role === item.role) {
      previous.parts[0].text += '\n\n' + item.parts[0].text;
    } else {
      contents.push(item);
    }
  }

  // A conversation must begin with a user turn.
  while (contents.length && contents[0].role !== 'user') {
    contents.shift();
  }

  if (!contents.length) {
    throw new Error('No valid user message for Gemini.');
  }

  const payload = JSON.stringify({
    systemInstruction: {
      parts: [{
        text: systemMessages.join('\n\n')
      }]
    },
    contents,
    generationConfig: {
      maxOutputTokens: 1400
    }
  });

  return new Promise((resolve, reject) => {
    const req = https.request({
      hostname: 'generativelanguage.googleapis.com',
      path: `/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      method: 'POST',
      headers: {
        'x-goog-api-key': apiKey,
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(payload)
      }
    }, (apiRes) => {
      let body = '';

      apiRes.on('data', chunk => {
        body += chunk.toString('utf8');
      });

      apiRes.on('end', () => {
        let parsed;

        try {
          parsed = JSON.parse(body);
        } catch (_) {
          parsed = null;
        }

        if (apiRes.statusCode < 200 || apiRes.statusCode >= 300) {
          const err = new Error(
            parsed?.error?.message || 'Gemini provider error'
          );

          err.providerStatus = apiRes.statusCode;
          err.retryable =
            apiRes.statusCode === 429 ||
            apiRes.statusCode >= 500;

          return reject(err);
        }

        const reply = parsed?.candidates?.[0]?.content?.parts
          ?.map(part => part.text || '')
          .join('')
          .trim();

        if (!reply) {
          const err = new Error(
            'Gemini returned an empty response.'
          );
          err.retryable = false;
          return reject(err);
        }

        resolve(reply);
      });
    });

    req.on('error', err => {
      err.retryable = true;
      reject(err);
    });

    req.setTimeout(45000, () => {
      const err = new Error('Gemini request timed out.');
      err.retryable = true;
      req.destroy(err);
    });

    req.write(payload);
    req.end();
  });
}
async function callGroq(messages) {
  const apiKey = (process.env.GROQ_API_KEY || '').trim();

  if (!apiKey) {
    throw Object.assign(new Error('Missing GROQ_API_KEY'), {
      statusCode: 503,
      publicMessage: 'AI is not configured on the server.'
    });
  }

  const model = (
    process.env.GROQ_MODEL || 'openai/gpt-oss-120b'
  ).trim();

  const payload = JSON.stringify({
    model,
    messages,
    temperature: 0.4,
    max_tokens: 1400
  });

  async function attemptRequest() {
    return new Promise((resolve, reject) => {
      const req = https.request({
        hostname: 'api.groq.com',
        path: '/openai/v1/chat/completions',
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(payload)
        }
      }, (apiRes) => {
        let body = '';

        apiRes.on('data', chunk => {
          body += chunk.toString('utf8');
        });

        apiRes.on('end', () => {
          let parsed;

          try {
            parsed = JSON.parse(body);
          } catch (_) {
            parsed = null;
          }

          if (apiRes.statusCode < 200 || apiRes.statusCode >= 300) {
            const err = new Error(
              parsed?.error?.message || 'Groq provider error'
            );

            err.providerStatus = apiRes.statusCode;
            err.retryable =
              apiRes.statusCode === 429 ||
              apiRes.statusCode >= 500;

            return reject(err);
          }

          const reply =
            parsed?.choices?.[0]?.message?.content;

          if (typeof reply !== 'string' || !reply.trim()) {
            return reject(new Error('Empty AI response'));
          }

          resolve(reply.trim());
        });
      });

      req.on('error', (err) => {
        err.retryable = true;
        reject(err);
      });

      req.setTimeout(45000, () => {
        const err = new Error('Groq request timed out');
        err.retryable = true;
        req.destroy(err);
      });

      req.write(payload);
      req.end();
    });
  }

  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      return await attemptRequest();
    } catch (err) {
      console.error(
        `[AI] Groq attempt ${attempt} failed:`,
        err.providerStatus || '',
        err.message
      );

      if (!err.retryable || attempt === 3) {
        throw Object.assign(err, {
          statusCode: 502,
          publicMessage:
            'The AI service could not complete the request right now. Please try again.'
        });
      }

      await new Promise(resolve =>
        setTimeout(resolve, attempt * 1200)
      );
    }
  }
}
async function callAI(messages) {
  const provider = (
    process.env.AI_PROVIDER || 'gemini'
  ).trim().toLowerCase();

  const fallback = (
    process.env.AI_FALLBACK || 'groq'
  ).trim().toLowerCase();

  if (provider === 'groq') {
    return await callGroq(messages);
  }

  if (provider !== 'gemini') {
    throw Object.assign(new Error('Invalid AI provider'), {
      statusCode: 500,
      publicMessage: 'AI provider configuration is invalid.'
    });
  }

  try {
    console.log('[AI] Using Gemini as primary provider.');
    return await callGemini(messages);

  } catch (err) {
    console.error('[AI] Gemini failed:', err.message);

    if (
      fallback === 'groq' &&
      err.retryable &&
      (process.env.GROQ_API_KEY || '').trim()
    ) {
      console.log('[AI] Switching to Groq backup.');

      return await callGroq(messages);
    }

    throw Object.assign(err, {
      statusCode: err.statusCode || 502,
      publicMessage:
        'The AI service could not complete the request right now. Please try again.'
    });
  }
}
async function handleChat(req, res) {
  if (req.method !== 'POST') {
    return sendJson(res, 405, { error: 'Method not allowed' });
  }
  let body;
  try {
    body = await readBody(req);
  } catch (_) {
    return sendJson(res, 413, { error: 'Request too large.' });
  }

  let parsed;
  try {
    parsed = body ? JSON.parse(body) : {};
  } catch (_) {
    return sendJson(res, 400, { error: 'Invalid JSON body.' });
  }

  const messages = normalizeMessages(parsed.messages);
  const singleMessage = typeof parsed.message === 'string' ? parsed.message.trim() : '';
  const finalUserMessages =
    messages || (singleMessage ? [{ role: 'user', content: singleMessage.slice(0, 4000) }] : null);

  if (!finalUserMessages) {
    return sendJson(res, 400, { error: 'A message is required.' });
  }

  const preferencesPrompt = buildPreferencePrompt(parsed.preferences);

const systemContent = [
  buildSystemPrompt(),
  '',
  preferencesPrompt
].filter(Boolean).join('\n');

const system = {
  role: 'system',
  content: systemContent
};

const withoutSystem = finalUserMessages.filter(
  (m) => m.role !== 'system'
);

const hadithContext = parsed.hadithContext &&
  parsed.hadithContext.role === 'system' &&
  typeof parsed.hadithContext.content === 'string'
    ? {
        role: 'system',
        content: parsed.hadithContext.content.slice(0, 60000)
      }
    : null;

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
      content:
        'Web lookup notes (use only if relevant, do not mention these notes, and prefer the website map for website questions):\n' +
        webContext
    });
  }
if (hadithContext) {
  payloadMessages.push(hadithContext);
}

payloadMessages.push(...withoutSystem);

  try {
    const reply = await callAI(payloadMessages);
    return sendJson(res, 200, { reply });
  } catch (e) {
    const status = e.statusCode || 500;
    const msg = e.publicMessage || 'Something went wrong. Please try again.';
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
  let rel = decoded;
  if (rel === '/' || rel === '') rel = '/index.html';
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
        res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
        return res.end(
          '<!doctype html><html><head><meta charset="utf-8"><title>Not found</title></head><body style="font-family:Inter,Arial,sans-serif;padding:40px;color:#2d3748"><h1>Page not found</h1><p><a href="/" style="color:#136f3c">Return to Noor Al Huda</a></p></body></html>'
        );
      }
      const ext = path.extname(filePath).toLowerCase();
      const contentType = MIME_TYPES[ext] || 'application/octet-stream';
      res.writeHead(200, {
        'Content-Type': contentType,
        'Content-Length': data.length,
        'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=3600'
      });
      res.end(data);
    });
  });
}

const server = http.createServer(async (req, res) => {
  const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);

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
    res.setHeader('Access-Control-Allow-Origin', '*');
    return handleChat(req, res);
  }

  if (urlObj.pathname === '/api/health') {
    const provider = (
  process.env.AI_PROVIDER || 'gemini'
).trim().toLowerCase();

const geminiConfigured = Boolean(
  (process.env.GEMINI_API_KEY || '').trim()
);

const groqConfigured = Boolean(
  (process.env.GROQ_API_KEY || '').trim()
);

const configured =
  provider === 'gemini'
    ? geminiConfigured || groqConfigured
    : provider === 'groq'
      ? groqConfigured
      : false;

return sendJson(res, 200, {
  ok: true,
  aiConfigured: configured,
  provider,
  geminiConfigured,
  groqConfigured
});
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Method not allowed');
  }

  return serveStatic(req, res, urlObj);
});

server.listen(PORT, () => {
  const provider = (
  process.env.AI_PROVIDER || 'gemini'
).trim().toLowerCase();

const configured = Boolean(
  (process.env.GEMINI_API_KEY || '').trim() ||
  (process.env.GROQ_API_KEY || '').trim()
);

console.log(`Noor Al Huda server running on http://localhost:${PORT}`);
console.log(`Primary AI provider: ${provider}`);
console.log(`AI configured: ${configured ? 'yes' : 'no'}`);
});