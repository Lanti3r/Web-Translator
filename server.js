/**
 * Link Translator Cloud Server (Node.js 18+)
 * Features:
 * - Multi-provider Free AI Novel Translation: Groq (gsk_), OpenRouter (sk-or-), Cerebras (csk_), Gemini (AIza)
 * - Supports Render Environment Variables: AI_API_KEY, GROQ_API_KEY, OPENROUTER_API_KEY, GEMINI_API_KEY
 * - Context-aware chunked translation (maintains character pronouns, tone, and glossary across the chapter)
 * - Fast batched Google Translate + SimplyTranslate fallback when no AI key is provided
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const url = require('url');

const PORT = process.env.PORT || 8765;
const WEB_ROOT = path.join(__dirname, 'web');

// Translation Cache
const translationCache = new Map();

function sendJson(res, statusCode, data) {
  const payload = Buffer.from(JSON.stringify(data), 'utf8');
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': payload.length,
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type'
  });
  res.end(payload);
}

function parseBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', chunk => {
      body += chunk;
      if (body.length > 10 * 1024 * 1024) {
        req.destroy();
        reject(new Error('Request entity too large'));
      }
    });
    req.on('end', () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon'
};

function serveStatic(req, res, pathname) {
  let relativePath = pathname === '/' ? '/index.html' : pathname;
  const safePath = path.normalize(relativePath).replace(/^(\.\.[\/\\])+/, '');
  const filePath = path.join(WEB_ROOT, safePath);

  if (!filePath.startsWith(WEB_ROOT)) {
    res.writeHead(403);
    return res.end('Forbidden');
  }

  fs.stat(filePath, (err, stats) => {
    if (err || !stats.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Not Found');
    }

    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';
    res.writeHead(200, {
      'Content-Type': contentType,
      'Content-Length': stats.size,
      'Cache-Control': 'no-cache'
    });
    fs.createReadStream(filePath).pipe(res);
  });
}

async function fetchWebPage(targetUrl) {
  let finalUrl = targetUrl;
  if (!/^https?:\/\//i.test(finalUrl)) {
    finalUrl = 'https://' + finalUrl;
  }

  const headers = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
    'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8',
    'Accept-Language': 'en-US,en;q=0.9,th;q=0.8',
    'Accept-Encoding': 'gzip, deflate, br',
    'Cache-Control': 'no-cache'
  };

  const resp = await fetch(finalUrl, {
    headers,
    redirect: 'follow'
  });

  if (!resp.ok) {
    throw new Error(`ไม่สามารถโหลดหน้าเว็บได้ (HTTP ${resp.status} ${resp.statusText})`);
  }

  const html = await resp.text();
  return { html, finalUrl: resp.url || finalUrl };
}

function decodeHtmlEntities(str) {
  if (!str) return '';
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&ldquo;/g, '“')
    .replace(/&rdquo;/g, '”')
    .replace(/&lsquo;/g, '‘')
    .replace(/&rsquo;/g, '’')
    .replace(/&mdash;/g, '—')
    .replace(/&ndash;/g, '–')
    .replace(/&hellip;/g, '…')
    .replace(/&#x([0-9a-fA-F]+);/g, (_, code) => String.fromCharCode(parseInt(code, 16)))
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(parseInt(code, 10)));
}

function cleanRawText(str) {
  return decodeHtmlEntities(str || '')
    .replace(/\r/g, ' ')
    .replace(/\t/g, ' ')
    .replace(/\u00a0/g, ' ')
    .replace(/[ \u00A0]{2,}/g, ' ')
    .trim();
}

function isNoisyOrSettingText(text) {
  if (!text) return true;
  const t = text.trim().toLowerCase();
  if (t.length < 2) return true;
  if (/^(font size|line height|reading mode|settings|theme|dark mode|light mode|page width|paragraph spacing|auto scroll|bookmark|comment|comments|report chapter|report|prev|previous|next|table of contents|menu|home|advertisement|sponsored)$/i.test(t)) return true;
  if (/^(ขนาดตัวอักษร|ระยะห่างบรรทัด|โหมดการอ่าน|ตั้งค่า|ธีม|สารบัญ|รายงานตอนเสีย)$/i.test(t)) return true;
  if (/(font\s*size\s*[:\d]|line\s*height\s*[:\d]|reading\s*mode|spacing\s*[:\d])/i.test(t)) return true;
  return false;
}

function extractTitle(html) {
  const ogMatch = html.match(/<meta\s+property=["']og:title["']\s+content=["']([^"']+)["']/i) ||
                  html.match(/<meta\s+content=["']([^"']+)["']\s+property=["']og:title["']/i);
  if (ogMatch && ogMatch[1]) return cleanRawText(ogMatch[1]);

  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  if (titleMatch && titleMatch[1]) return cleanRawText(titleMatch[1]);

  const h1Match = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
  if (h1Match && h1Match[1]) return cleanRawText(h1Match[1]);

  return 'เนื้อหาจากเว็บไซต์';
}

function mergeSplitNovelSentences(paragraphs, blockTags) {
  if (paragraphs.length <= 1) return { paragraphs, blockTags };

  const mergedParas = [];
  const mergedTags = [];

  for (let i = 0; i < paragraphs.length; i++) {
    const currText = paragraphs[i];
    const currTag = blockTags[i] || 'p';

    if (mergedParas.length === 0) {
      mergedParas.push(currText);
      mergedTags.push(currTag);
      continue;
    }

    const prevIndex = mergedParas.length - 1;
    const prevText = mergedParas[prevIndex];
    const prevTag = mergedTags[prevIndex];

    const prevEndsWithTerminator = /[.!?…]["'”’\]]?\s*$/.test(prevText);
    const currStartsWithLower = /^[a-z]/.test(currText);
    const prevEndsWithCommaOrDash = /[,;:\-—–]["'”’]?\s*$/.test(prevText);
    const prevShortLine = prevText.length < 80 && !prevEndsWithTerminator;

    let shouldMerge = false;
    if (prevTag === 'p' && currTag === 'p') {
      if (currStartsWithLower || prevEndsWithCommaOrDash || (prevShortLine && !prevEndsWithTerminator)) {
        shouldMerge = true;
      }
    }

    if (shouldMerge) {
      mergedParas[prevIndex] = prevText + ' ' + currText;
    } else {
      mergedParas.push(currText);
      mergedTags.push(currTag);
    }
  }

  return { paragraphs: mergedParas, blockTags: mergedTags };
}

function extractHtmlContent(html, fullPage = false) {
  const title = extractTitle(html);

  let sanitized = html
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, ' ')
    .replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, ' ')
    .replace(/<noscript\b[^<]*(?:(?!<\/noscript>)<[^<]*)*<\/noscript>/gi, ' ')
    .replace(/<svg\b[^<]*(?:(?!<\/svg>)<[^<]*)*<\/svg>/gi, ' ')
    .replace(/<dialog\b[^<]*(?:(?!<\/dialog>)<[^<]*)*<\/dialog>/gi, ' ');

  if (!fullPage) {
    sanitized = sanitized
      .replace(/<nav\b[^<]*(?:(?!<\/nav>)<[^<]*)*<\/nav>/gi, ' ')
      .replace(/<footer\b[^<]*(?:(?!<\/footer>)<[^<]*)*<\/footer>/gi, ' ');
  }

  let contentHtml = sanitized;
  if (!fullPage) {
    const articleMatches = [...sanitized.matchAll(/<article\b[^>]*>([\s\S]*?)<\/article>/gi)];
    if (articleMatches.length > 0) {
      let longestArticle = articleMatches[0][1];
      for (const m of articleMatches) {
        if (m[1].length > longestArticle.length) {
          longestArticle = m[1];
        }
      }
      if (longestArticle.length > 400) {
        contentHtml = longestArticle;
      }
    }
  }

  const blockRegex = /<(h[1-6]|p|blockquote|pre|li)\b([^>]*)>([\s\S]*?)<\/\1>/gi;
  const rawParas = [];
  const rawTags = [];

  let match;
  while ((match = blockRegex.exec(contentHtml)) !== null) {
    const tagName = match[1].toLowerCase();
    const attributes = match[2];
    const innerHtml = match[3];

    if (/aria-hidden=["']true["']/i.test(attributes)) continue;
    if (/class=["'][^"']*(settings|read-panel|config|font-size|toc-container|modal|ln-read-panel)[^"']*["']/i.test(attributes)) continue;

    const textOnly = innerHtml.replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, ' ');
    const cleaned = cleanRawText(textOnly);

    if (cleaned.length > 0 && !isNoisyOrSettingText(cleaned)) {
      rawParas.push(cleaned);
      rawTags.push(tagName);
    }
  }

  const dedupeParas = [];
  const dedupeTags = [];
  for (let i = 0; i < rawParas.length; i++) {
    if (dedupeParas.length > 0 && dedupeParas[dedupeParas.length - 1] === rawParas[i]) {
      continue;
    }
    dedupeParas.push(rawParas[i]);
    dedupeTags.push(rawTags[i]);
  }

  const merged = mergeSplitNovelSentences(dedupeParas, dedupeTags);

  return {
    title,
    paragraphs: merged.paragraphs,
    blockTags: merged.blockTags
  };
}

function extractChapterNav(html, currentUrl) {
  let prevUrl = null;
  let nextUrl = null;

  try {
    const linkRegex = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
    let match;
    while ((match = linkRegex.exec(html)) !== null) {
      const attrs = match[1];
      const text = match[2].replace(/<[^>]+>/g, ' ').trim().toLowerCase();

      const hrefMatch = attrs.match(/href=["']([^"']+)["']/i);
      if (!hrefMatch) continue;
      const href = hrefMatch[1].trim();
      if (!href || href === '#' || href.startsWith('javascript:')) continue;

      let absoluteUrl;
      try {
        absoluteUrl = new URL(href, currentUrl).href;
      } catch {
        continue;
      }

      if (absoluteUrl === currentUrl) continue;

      const isNext = /(next\s*chapter|ตอนต่อไป|next\s*chap|chapter\s*next|\bnext\b|ln-chapnav-next)/i.test(attrs + ' ' + text);
      const isPrev = /(prev(ious)?\s*chapter|ตอนก่อนหน้า|prev\s*chap|chapter\s*prev|\bprev\b|ln-chapnav-prev)/i.test(attrs + ' ' + text);

      if (isNext && !nextUrl) {
        nextUrl = absoluteUrl;
      } else if (isPrev && !prevUrl) {
        prevUrl = absoluteUrl;
      }
    }
  } catch (err) {
    console.error('Error extracting chapter nav:', err);
  }

  return { prevUrl: prevUrl || '', nextUrl: nextUrl || '' };
}

// Normalize glossary from either Array [{from, to}] or Object {k: v}
function normalizeGlossary(glossaryInput) {
  const rules = [];
  if (Array.isArray(glossaryInput)) {
    for (const item of glossaryInput) {
      if (item && typeof item.from === 'string' && item.from.trim()) {
        rules.push({ from: item.from.trim(), to: (item.to || '').trim() });
      }
    }
  } else if (glossaryInput && typeof glossaryInput === 'object') {
    for (const [k, v] of Object.entries(glossaryInput)) {
      if (k && k.trim()) {
        rules.push({ from: k.trim(), to: String(v || '').trim() });
      }
    }
  }
  return rules.sort((a, b) => b.from.length - a.from.length);
}

function applyGlossary(text, rules) {
  if (!text || !rules || rules.length === 0) return text;
  let result = text;
  for (const rule of rules) {
    const escaped = rule.from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    result = result.replace(new RegExp(escaped, 'gi'), rule.to);
  }
  return result;
}

// Light cleanup for machine translation fallback
function polishThaiText(text) {
  if (!text) return text;
  return text
    .replace(/\s+([,.)\]”])/g, '$1')
    .replace(/([(“\[])\s+/g, '$1')
    .replace(/([ก-๛])\s+([ๆฯ])/g, '$1$2')
    .trim();
}

// Fast batched Google Translate (reduces 80 requests to ~4 batched requests)
async function translateWithGoogle(texts, targetLang = 'th', sourceLang = 'auto') {
  const results = new Array(texts.length);
  const uncachedIndices = [];

  for (let i = 0; i < texts.length; i++) {
    const t = texts[i];
    if (!t || !t.trim()) {
      results[i] = '';
      continue;
    }
    const cacheKey = `g:${sourceLang}:${targetLang}:${t}`;
    if (translationCache.has(cacheKey)) {
      results[i] = translationCache.get(cacheKey);
    } else {
      uncachedIndices.push(i);
    }
  }

  // Group uncached into batches of max ~1400 chars and max 15 items
  const batches = [];
  let curBatch = [];
  let curLen = 0;
  for (const idx of uncachedIndices) {
    const t = texts[idx];
    if (curBatch.length > 0 && (curLen + t.length > 1400 || curBatch.length >= 15)) {
      batches.push(curBatch);
      curBatch = [];
      curLen = 0;
    }
    curBatch.push(idx);
    curLen += t.length + 12;
  }
  if (curBatch.length > 0) batches.push(curBatch);

  for (const batch of batches) {
    if (batch.length === 1) {
      const idx = batch[0];
      const translated = await googleTranslateSingle(texts[idx], targetLang, sourceLang);
      const polished = targetLang === 'th' ? polishThaiText(translated) : translated;
      translationCache.set(`g:${sourceLang}:${targetLang}:${texts[idx]}`, polished);
      results[idx] = polished;
      continue;
    }

    // Use double newline separator which Google preserves cleanly
    const combined = batch.map(idx => texts[idx].replace(/\r?\n+/g, ' ')).join('\n\n');
    const combinedTrans = await googleTranslateSingle(combined, targetLang, sourceLang);
    const parts = combinedTrans.split(/\n{2,}/);

    if (parts.length === batch.length) {
      for (let j = 0; j < batch.length; j++) {
        const idx = batch[j];
        const polished = targetLang === 'th' ? polishThaiText(parts[j]) : parts[j].trim();
        translationCache.set(`g:${sourceLang}:${targetLang}:${texts[idx]}`, polished);
        results[idx] = polished;
      }
    } else {
      // Mismatch fallback to single requests for this batch
      for (const idx of batch) {
        const translated = await googleTranslateSingle(texts[idx], targetLang, sourceLang);
        const polished = targetLang === 'th' ? polishThaiText(translated) : translated;
        translationCache.set(`g:${sourceLang}:${targetLang}:${texts[idx]}`, polished);
        results[idx] = polished;
      }
    }
  }

  return results;
}

async function googleTranslateSingle(text, targetLang, sourceLang) {
  const endpoint = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${encodeURIComponent(sourceLang)}&tl=${encodeURIComponent(targetLang)}&dt=t&q=${encodeURIComponent(text)}`;
  const resp = await fetch(endpoint, {
    headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' }
  });

  if (!resp.ok) {
    throw new Error(`Google Translate HTTP ${resp.status}`);
  }

  const data = await resp.json();
  let translated = '';
  if (Array.isArray(data) && Array.isArray(data[0])) {
    for (const piece of data[0]) {
      if (Array.isArray(piece) && piece[0]) {
        translated += piece[0];
      }
    }
  }
  return translated || text;
}

async function translateWithSimplyTranslate(texts, targetLang = 'th', sourceLang = 'auto') {
  const results = [];
  const engines = ['iciba', 'reverso', 'google'];

  for (const text of texts) {
    if (!text || !text.trim()) {
      results.push('');
      continue;
    }

    const cacheKey = `st:${sourceLang}:${targetLang}:${text}`;
    if (translationCache.has(cacheKey)) {
      results.push(translationCache.get(cacheKey));
      continue;
    }

    let translated = null;
    for (const engine of engines) {
      try {
        const endpoint = `https://simplytranslate.org/api/translate/?engine=${engine}&from=${sourceLang}&to=${targetLang}&text=${encodeURIComponent(text)}`;
        const resp = await fetch(endpoint, {
          headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' }
        });
        if (resp.ok) {
          const data = await resp.json();
          if (data && data.translated_text) {
            translated = targetLang === 'th' ? polishThaiText(data.translated_text) : data.translated_text;
            break;
          }
        }
      } catch {
        // Try next engine
      }
    }

    const finalVal = translated || text;
    translationCache.set(cacheKey, finalVal);
    results.push(finalVal);
  }
  return results;
}

// Build rich AI literary translator system prompt
function buildNovelPrompt(targetLang, style, glossaryRules, expectedCount, contextPairs) {
  const langName = targetLang === 'th' ? 'ภาษาไทย' : targetLang;

  let systemPrompt;
  if (style === 'novel' && targetLang === 'th') {
    systemPrompt = `คุณคือนักแปลนิยายและไลท์โนเวลมืออาชีพระดับแนวหน้าของไทย (เชี่ยวชาญนิยายแฟนตาซี แอคชั่น ระบบ/เกม เกาหลี-ญี่ปุ่น)
ภารกิจของคุณคือแปลย่อหน้าต้นฉบับที่ได้รับ ให้เป็นภาษาไทยที่อ่านสนุก ลื่นไหล สละสลวยเหมือนนิยายแปลไทยคุณภาพสูงจากสำนักพิมพ์

กฎเหล็กในการแปลนิยาย (ห้ามแปลทื่อแบบ Google Translate เด็ดขาด):
1. **เรียบเรียงประโยคใหม่ให้เป็นธรรมชาติแบบภาษาไทย**: แปลเอาความหมาย อารมณ์ และจังหวะการเล่าเรื่อง ไม่ต้องเรียงคำตามไวยากรณ์อังกฤษ
2. **การละประธานและสรรพนาม**: ภาษาไทยไม่นิยมใส่คำว่า "ของเขา", "ของเธอ", "มัน", "ฉัน" ซ้ำๆ ทุกประโยค หากบริบทชัดเจนอยู่แล้วให้ละประธานหรือใช้คำเชื่อมให้ลื่นไหล และเลือกสรรพนามให้เหมาะกับตัวละคร/บรรยากาศเรื่อง (เช่น ข้า/เจ้า, ฉัน/นาย, ผม/คุณ, ท่าน/พี่/น้อง) และใช้ให้คงที่สม่ำเสมอ
3. **บทสนทนาและอารมณ์ตัวละคร**: บทพูดในเครื่องหมายคำพูด (“...”) ต้องฟังดูเป็นธรรมชาติเหมือนคนพูดจริงๆ มีคำลงท้ายและอารมณ์สมจริง (เช่น "งั้นเหรอ", "บ้าเอ๊ย", "หา?!", "ใจเย็นน่า", "รีบไปเถอะ")
4. **หน้าต่างระบบและคำศัพท์แฟนตาซี**: ข้อความหน้าต่างสถานะ/สกิล/ระบบ เช่น [System], [Quest] ให้แปลเป็นสำนวนเกม/นิยายแฟนตาซีไทยที่กระชับและเท่
5. **ความถูกต้องของจำนวนย่อหน้า**: คุณจะได้รับข้อความแบบ JSON object ที่มี key "paragraphs" จำนวน ${expectedCount} ย่อหน้า ต้องตอบกลับเป็น JSON object รูปแบบ { "translations": [ ... ] } ที่มีจำนวนสมาชิกตรงกันเป๊ะคือ ${expectedCount} รายการ ตามลำดับเดิม ห้ามรวมย่อหน้าหรือข้ามย่อหน้าเด็ดขาด`;
  } else {
    systemPrompt = `You are a professional literary translator. Translate the given array of paragraphs into natural, fluent ${langName}.
Preserve tone, meaning, and formatting.
You will receive a JSON object with "paragraphs" containing ${expectedCount} items.
Return ONLY a valid JSON object of the form { "translations": [ ... ] } with EXACTLY ${expectedCount} translated strings in the exact same order.`;
  }

  if (glossaryRules && glossaryRules.length > 0) {
    systemPrompt += `\n\nคำศัพท์เฉพาะ / ชื่อเฉพาะ (ต้องใช้คำแปลเหล่านี้เท่านั้นเพื่อให้ตรงกันทั้งเรื่อง):\n` +
      glossaryRules.map(r => `- "${r.from}" -> "${r.to}"`).join('\n');
  }

  if (contextPairs && contextPairs.length > 0) {
    systemPrompt += `\n\nบริบทต่อเนื่องจากย่อหน้าก่อนหน้า (ไว้อ่านทำความเข้าใจอารมณ์ สรรพนาม และชื่อตัวละคร ห้ามนำไปรวมในผลลัพธ์):\n` +
      contextPairs.map(p => `Original: ${p.orig}\nTranslated: ${p.trans}`).join('\n---\n');
  }

  return systemPrompt;
}

// Detect LLM Provider by key prefix
function getProviderInfo(apiKey) {
  if (apiKey.startsWith('gsk_')) {
    return {
      name: 'Groq AI (Llama 3.3 70B)',
      type: 'openai-compat',
      url: 'https://api.groq.com/openai/v1/chat/completions',
      model: 'llama-3.3-70b-versatile'
    };
  }
  if (apiKey.startsWith('sk-or-')) {
    return {
      name: 'OpenRouter AI (Free LLM)',
      type: 'openai-compat',
      url: 'https://openrouter.ai/api/v1/chat/completions',
      model: 'google/gemini-2.0-flash-exp:free',
      fallbackModels: ['qwen/qwen-2.5-72b-instruct:free', 'meta-llama/llama-3.3-70b-instruct:free']
    };
  }
  if (apiKey.startsWith('csk-')) {
    return {
      name: 'Cerebras AI (Llama 3.3 70B)',
      type: 'openai-compat',
      url: 'https://api.cerebras.ai/v1/chat/completions',
      model: 'llama-3.3-70b'
    };
  }
  return {
    name: 'Gemini AI',
    type: 'gemini',
    model: 'gemini-2.5-flash',
    fallbackModels: ['gemini-2.0-flash']
  };
}

async function callOpenAICompat(endpoint, apiKey, model, systemPrompt, userPayload) {
  const headers = {
    'Authorization': `Bearer ${apiKey}`,
    'Content-Type': 'application/json'
  };
  if (endpoint.includes('openrouter.ai')) {
    headers['HTTP-Referer'] = 'https://github.com/link-translator';
    headers['X-Title'] = 'Link Translator';
  }

  const bodyObj = {
    model,
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPayload }
    ],
    temperature: 0.45
  };

  if (endpoint.includes('groq.com') || endpoint.includes('cerebras.ai')) {
    bodyObj.response_format = { type: 'json_object' };
  }

  const resp = await fetch(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify(bodyObj)
  });

  if (!resp.ok) {
    const errText = await resp.text();
    throw new Error(`AI API error (${resp.status}): ${errText}`);
  }

  const data = await resp.json();
  const raw = data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
  if (!raw) throw new Error('Empty response from AI API');

  return parseTranslationsJson(raw);
}

async function callGeminiAPI(apiKey, model, systemPrompt, userPayload) {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
  const resp = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: systemPrompt }] },
      contents: [{ role: 'user', parts: [{ text: userPayload }] }],
      generationConfig: {
        temperature: 0.45,
        responseMimeType: 'application/json'
      }
    })
  });

  if (!resp.ok) {
    const errText = await resp.text();
    throw new Error(`Gemini API error (${resp.status}): ${errText}`);
  }

  const data = await resp.json();
  const raw = data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts[0].text;
  if (!raw) throw new Error('Empty response from Gemini API');

  return parseTranslationsJson(raw);
}

function parseTranslationsJson(rawText) {
  const clean = rawText
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/, '')
    .replace(/```\s*$/, '')
    .trim();

  const parsed = JSON.parse(clean);
  if (Array.isArray(parsed)) return parsed;
  if (parsed && Array.isArray(parsed.translations)) return parsed.translations;
  if (parsed && typeof parsed === 'object') {
    const values = Object.values(parsed);
    if (values.length === 1 && Array.isArray(values[0])) return values[0];
  }
  throw new Error('Invalid JSON structure from AI');
}

// Context-aware Chunked AI Translation
async function translateWithLLM(texts, apiKey, targetLang = 'th', style = 'novel', glossaryRules = []) {
  const provider = getProviderInfo(apiKey);
  const results = new Array(texts.length);

  // Split into manageable chunks of 14 paragraphs / max 3200 chars
  const chunks = [];
  let curIndices = [];
  let curChars = 0;

  for (let i = 0; i < texts.length; i++) {
    const t = texts[i] || '';
    if (!t.trim()) {
      results[i] = '';
      continue;
    }
    const cacheKey = `ai:${provider.name}:${style}:${targetLang}:${t}`;
    // Only use cache if no glossary changed or handle glossary post-apply
    if (glossaryRules.length === 0 && translationCache.has(cacheKey)) {
      results[i] = translationCache.get(cacheKey);
      continue;
    }

    if (curIndices.length > 0 && (curIndices.length >= 14 || curChars + t.length > 3200)) {
      chunks.push(curIndices);
      curIndices = [];
      curChars = 0;
    }
    curIndices.push(i);
    curChars += t.length;
  }
  if (curIndices.length > 0) chunks.push(curIndices);

  let recentContext = [];
  let activeModel = provider.model;
  let usedEngineName = provider.name;

  for (const chunkIndices of chunks) {
    const chunkTexts = chunkIndices.map(idx => texts[idx]);
    const userPayload = JSON.stringify({ paragraphs: chunkTexts });
    const systemPrompt = buildNovelPrompt(targetLang, style, glossaryRules, chunkTexts.length, recentContext);

    let translatedChunk = null;
    let lastErr = null;

    const modelsToTry = Array.from(new Set([activeModel, ...(provider.fallbackModels || [])]));
    for (const modelCandidate of modelsToTry) {
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          if (provider.type === 'openai-compat') {
            translatedChunk = await callOpenAICompat(provider.url, apiKey, modelCandidate, systemPrompt, userPayload);
          } else {
            translatedChunk = await callGeminiAPI(apiKey, modelCandidate, systemPrompt, userPayload);
          }

          if (Array.isArray(translatedChunk) && translatedChunk.length === chunkTexts.length) {
            activeModel = modelCandidate;
            break;
          } else if (Array.isArray(translatedChunk) && translatedChunk.length > 0) {
            // Length mismatch: retry once, or pad on 2nd attempt
            if (attempt === 1) break;
            translatedChunk = null;
          }
        } catch (err) {
          lastErr = err;
          // If auth or billing error (401/403), don't waste retries on same model
          if (err.message && (err.message.includes('(401)') || err.message.includes('(403)'))) {
            break;
          }
        }
      }
      if (translatedChunk && translatedChunk.length === chunkTexts.length) break;
    }

    if (!translatedChunk || translatedChunk.length === 0) {
      throw lastErr || new Error('AI translation failed for chunk');
    }

    // Store results and update sliding context window (last 2 pairs)
    const nextContext = [];
    for (let j = 0; j < chunkIndices.length; j++) {
      const origIdx = chunkIndices[j];
      const transText = (j < translatedChunk.length && translatedChunk[j] != null)
        ? String(translatedChunk[j]).trim()
        : texts[origIdx];

      results[origIdx] = transText;
      if (glossaryRules.length === 0) {
        translationCache.set(`ai:${provider.name}:${style}:${targetLang}:${texts[origIdx]}`, transText);
      }

      if (j >= chunkIndices.length - 2) {
        nextContext.push({ orig: texts[origIdx], trans: transText });
      }
    }
    recentContext = nextContext;
  }

  return { translations: results, engine: usedEngineName };
}

// HTTP Server
const server = http.createServer(async (req, res) => {
  const parsedUrl = url.parse(req.url, true);
  const pathname = parsedUrl.pathname;

  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type'
    });
    return res.end();
  }

  if (pathname === '/api/health') {
    return sendJson(res, 200, {
      ok: true,
      service: 'LinkTranslator-Cloud',
      hasServerKey: Boolean(process.env.AI_API_KEY || process.env.GROQ_API_KEY || process.env.OPENROUTER_API_KEY || process.env.GEMINI_API_KEY)
    });
  }

  if (pathname === '/api/translate-url' && req.method === 'POST') {
    const startTime = Date.now();
    try {
      const body = await parseBody(req);
      const targetUrl = (body.url || '').trim();
      const sourceLang = body.sourceLang || 'auto';
      const targetLang = body.targetLang || 'th';
      const mode = body.mode || 'article';
      const style = body.style || 'novel';
      const userApiKey = (body.geminiApiKey || '').trim();
      const envApiKey = (process.env.AI_API_KEY || process.env.GROQ_API_KEY || process.env.OPENROUTER_API_KEY || process.env.GEMINI_API_KEY || '').trim();
      const effectiveApiKey = userApiKey || envApiKey;
      const glossaryRules = normalizeGlossary(body.glossary);

      if (!targetUrl) {
        return sendJson(res, 400, { error: 'กรุณาวางลิงก์ที่ต้องการแปล' });
      }

      const { html, finalUrl } = await fetchWebPage(targetUrl);
      const extracted = extractHtmlContent(html, mode === 'full');
      const nav = extractChapterNav(html, finalUrl);

      if (extracted.paragraphs.length === 0 && !extracted.title) {
        return sendJson(res, 422, { error: 'ไม่พบข้อความที่สามารถอ่านได้ในหน้าเว็บนี้' });
      }

      const toTranslate = [];
      const hasTitle = Boolean(extracted.title);
      if (hasTitle) toTranslate.push(extracted.title);
      toTranslate.push(...extracted.paragraphs);

      let translated = [];
      let engine = 'Google Translate';

      if (effectiveApiKey) {
        try {
          const llmRes = await translateWithLLM(toTranslate, effectiveApiKey, targetLang, style, glossaryRules);
          translated = llmRes.translations;
          engine = llmRes.engine;
        } catch (llmErr) {
          // If the user manually entered a key in UI, report the error clearly instead of silently giving robotic translation
          if (userApiKey) {
            return sendJson(res, 502, {
              error: `เชื่อมต่อ AI ไม่สำเร็จ (${llmErr.message}) — กรุณาตรวจสอบ Key ใน ⚙️ ตั้งค่าเพิ่มเติม หรือกดล้าง Key เพื่อใช้ Google แปลแทน`
            });
          }
          console.warn('Env AI Key failed, falling back to Google:', llmErr.message);
        }
      }

      if (translated.length === 0) {
        try {
          translated = await translateWithGoogle(toTranslate, targetLang, sourceLang);
          engine = 'Google Translate (แปลพื้นฐาน — ใส่ Key ฟรีใน ⚙️ เพื่อแปลสำนวนนิยาย)';
        } catch (googleErr) {
          console.warn('Google failed, fallback to SimplyTranslate:', googleErr.message);
          translated = await translateWithSimplyTranslate(toTranslate, targetLang, sourceLang);
          engine = 'SimplyTranslate';
        }
      }

      let translatedTitle = '';
      let offset = 0;
      if (hasTitle && translated.length > 0) {
        translatedTitle = applyGlossary(translated[0], glossaryRules);
        offset = 1;
      }

      const pairs = [];
      let totalChars = 0;
      const originalLines = [];
      const translatedLines = [];

      for (let i = 0; i < extracted.paragraphs.length; i++) {
        const orig = extracted.paragraphs[i];
        const tag = extracted.blockTags[i] || 'p';
        const rawTrans = (i + offset < translated.length) ? translated[i + offset] : orig;
        const trans = applyGlossary(rawTrans, glossaryRules);

        totalChars += orig.length;
        pairs.push({ original: orig, translated: trans, tag: tag });
        originalLines.push(orig);
        translatedLines.push(trans);
      }

      return sendJson(res, 200, {
        sourceUrl: finalUrl,
        title: extracted.title,
        translatedTitle: translatedTitle,
        prevUrl: nav.prevUrl,
        nextUrl: nav.nextUrl,
        detectedLang: sourceLang,
        targetLang: targetLang,
        engine: engine,
        mode: mode,
        paragraphs: pairs,
        fullOriginal: originalLines.join('\n\n'),
        fullTranslated: translatedLines.join('\n\n'),
        stats: {
          paragraphCount: pairs.length,
          charCount: totalChars,
          elapsedMs: Date.now() - startTime
        }
      });
    } catch (err) {
      console.error('Translate URL error:', err);
      return sendJson(res, 500, { error: err.message || 'เกิดข้อผิดพลาดในการแปลลิงก์' });
    }
  }

  if (pathname === '/api/translate-text' && req.method === 'POST') {
    const startTime = Date.now();
    try {
      const body = await parseBody(req);
      const text = (body.text || '').trim();
      const sourceLang = body.sourceLang || 'auto';
      const targetLang = body.targetLang || 'th';
      const style = body.style || 'novel';
      const userApiKey = (body.geminiApiKey || '').trim();
      const envApiKey = (process.env.AI_API_KEY || process.env.GROQ_API_KEY || process.env.OPENROUTER_API_KEY || process.env.GEMINI_API_KEY || '').trim();
      const effectiveApiKey = userApiKey || envApiKey;
      const glossaryRules = normalizeGlossary(body.glossary);

      if (!text) {
        return sendJson(res, 400, { error: 'กรุณาใส่ข้อความที่ต้องการแปล' });
      }

      const rawLines = text.split(/\r?\n/).map(l => l.trim()).filter(l => l.length > 0);
      const paragraphs = rawLines.length > 0 ? rawLines : [text];

      let translated = [];
      let engine = 'Google Translate';

      if (effectiveApiKey) {
        try {
          const llmRes = await translateWithLLM(paragraphs, effectiveApiKey, targetLang, style, glossaryRules);
          translated = llmRes.translations;
          engine = llmRes.engine;
        } catch (llmErr) {
          if (userApiKey) {
            return sendJson(res, 502, {
              error: `เชื่อมต่อ AI ไม่สำเร็จ (${llmErr.message})`
            });
          }
          console.warn('Env AI Key failed, fallback to Google:', llmErr.message);
        }
      }

      if (translated.length === 0) {
        try {
          translated = await translateWithGoogle(paragraphs, targetLang, sourceLang);
          engine = 'Google Translate (แปลพื้นฐาน — ใส่ Key ฟรีใน ⚙️ เพื่อแปลสำนวนนิยาย)';
        } catch (googleErr) {
          console.warn('Google failed, fallback to SimplyTranslate:', googleErr.message);
          translated = await translateWithSimplyTranslate(paragraphs, targetLang, sourceLang);
          engine = 'SimplyTranslate';
        }
      }

      const pairs = [];
      let totalChars = 0;
      const originalLines = [];
      const translatedLines = [];

      for (let i = 0; i < paragraphs.length; i++) {
        const orig = paragraphs[i];
        const rawTrans = i < translated.length ? translated[i] : orig;
        const trans = applyGlossary(rawTrans, glossaryRules);

        totalChars += orig.length;
        pairs.push({ original: orig, translated: trans, tag: 'p' });
        originalLines.push(orig);
        translatedLines.push(trans);
      }

      return sendJson(res, 200, {
        sourceUrl: '',
        title: 'ผลการแปลข้อความ',
        translatedTitle: 'ผลการแปลข้อความ',
        prevUrl: '',
        nextUrl: '',
        detectedLang: sourceLang,
        targetLang: targetLang,
        engine: engine,
        mode: 'text',
        paragraphs: pairs,
        fullOriginal: originalLines.join('\n\n'),
        fullTranslated: translatedLines.join('\n\n'),
        stats: {
          paragraphCount: pairs.length,
          charCount: totalChars,
          elapsedMs: Date.now() - startTime
        }
      });
    } catch (err) {
      console.error('Translate text error:', err);
      return sendJson(res, 500, { error: err.message || 'เกิดข้อผิดพลาดในการแปลข้อความ' });
    }
  }

  serveStatic(req, res, pathname);
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`==============================================`);
  console.log(`  Link Translator Cloud Server`);
  console.log(`  Port: ${PORT}`);
  console.log(`  Status: Running on 0.0.0.0:${PORT}`);
  console.log(`==============================================`);
});
