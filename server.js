/**
 * Link Translator Cloud Server (Node.js 18+)
 * Matches all frontend routes: /api/translate-url, /api/translate-text, /api/health
 */

const http = require('http');
const https = require('https');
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
      'Cache-Control': 'public, max-age=3600'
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
    .replace(/&nbsp;/g, ' ')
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
  if (/^(font size|line height|reading mode|settings|theme|dark mode|light mode|page width|paragraph spacing|auto scroll|bookmark|comment|report chapter|report|prev|next|table of contents|menu|home)$/i.test(t)) return true;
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

    const prevEndsWithTerminator = /[.!?…]["'”]?\s*$/.test(prevText);
    const currStartsWithLower = /^[a-z]/.test(currText);
    const prevEndsWithCommaOrDash = /[,;:\-—–]["'”]?\s*$/.test(prevText);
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

function extractHtmlContent(html) {
  const title = extractTitle(html);

  // Strip script, style, noscript, svg, nav, footer
  let sanitized = html
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, ' ')
    .replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, ' ')
    .replace(/<noscript\b[^<]*(?:(?!<\/noscript>)<[^<]*)*<\/noscript>/gi, ' ')
    .replace(/<svg\b[^<]*(?:(?!<\/svg>)<[^<]*)*<\/svg>/gi, ' ')
    .replace(/<nav\b[^<]*(?:(?!<\/nav>)<[^<]*)*<\/nav>/gi, ' ')
    .replace(/<footer\b[^<]*(?:(?!<\/footer>)<[^<]*)*<\/footer>/gi, ' ');

  // Prefer article container if substantial
  let contentHtml = sanitized;
  const articleMatches = [...sanitized.matchAll(/<article\b[^>]*>([\s\S]*?)<\/article>/gi)];
  if (articleMatches.length > 0) {
    let longestArticle = articleMatches[0][1];
    for (const m of articleMatches) {
      if (m[1].length > longestArticle.length) {
        longestArticle = m[1];
      }
    }
    if (longestArticle.length > 500) {
      contentHtml = longestArticle;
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
    if (/class=["'][^"']*(settings|read-panel|config|font-size|toc-container|modal)[^"']*["']/i.test(attributes)) continue;

    const textOnly = innerHtml.replace(/<[^>]+>/g, ' ');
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

// Google Translate Batch
async function translateWithGoogle(texts, targetLang = 'th', sourceLang = 'auto') {
  const results = [];
  for (const text of texts) {
    if (!text || !text.trim()) {
      results.push('');
      continue;
    }

    const cacheKey = `g:${sourceLang}:${targetLang}:${text}`;
    if (translationCache.has(cacheKey)) {
      results.push(translationCache.get(cacheKey));
      continue;
    }

    const endpoint = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${sourceLang}&tl=${targetLang}&dt=t&q=${encodeURIComponent(text)}`;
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

    if (!translated) translated = text;
    translationCache.set(cacheKey, translated);
    results.push(translated);
  }
  return results;
}

// SimplyTranslate Fallback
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
            translated = data.translated_text;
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

// Groq / Gemini Translation
async function translateWithLLM(texts, apiKey, style = 'novel', glossary = {}) {
  const isGroq = apiKey.startsWith('gsk_');

  let prompt = `You are a master professional literary translator specializing in translating fantasy/action web novels into fluent, engaging Thai.
Translate the following array of paragraphs into Thai.
Translation rules:
1. Preserve the natural flow, dramatic tone, and rhythm of a high-quality Thai web novel.
2. Maintain all character names, ranks, and dialogue punctuation naturally.
3. Keep the exact same number of items and order in your output array.
4. Return ONLY a valid JSON array of strings containing the Thai translations, with no markdown code fences and no extra explanation.`;

  if (glossary && Object.keys(glossary).length > 0) {
    prompt += `\nGlossary (Use these exact Thai terms):\n` +
      Object.entries(glossary).map(([k, v]) => `- "${k}" -> "${v}"`).join('\n');
  }

  const userContent = JSON.stringify(texts);

  if (isGroq) {
    const resp = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        model: 'llama-3.3-70b-versatile',
        messages: [
          { role: 'system', content: prompt },
          { role: 'user', content: userContent }
        ],
        temperature: 0.3
      })
    });

    if (!resp.ok) {
      const errText = await resp.text();
      throw new Error(`Groq API error (${resp.status}): ${errText}`);
    }

    const data = await resp.json();
    const rawResult = data.choices[0].message.content.trim();
    const cleanJson = rawResult.replace(/^```json/i, '').replace(/^```/, '').replace(/```$/, '').trim();
    return JSON.parse(cleanJson);
  } else {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=${apiKey}`;
    const resp = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [
          { role: 'user', parts: [{ text: `${prompt}\n\nTexts to translate:\n${userContent}` }] }
        ]
      })
    });

    if (!resp.ok) {
      const errText = await resp.text();
      throw new Error(`Gemini API error (${resp.status}): ${errText}`);
    }

    const data = await resp.json();
    const rawResult = data.candidates[0].content.parts[0].text.trim();
    const cleanJson = rawResult.replace(/^```json/i, '').replace(/^```/, '').replace(/```$/, '').trim();
    return JSON.parse(cleanJson);
  }
}

function applyGlossary(text, glossary) {
  if (!text || !glossary || Object.keys(glossary).length === 0) return text;
  let result = text;
  for (const [find, replace] of Object.entries(glossary)) {
    if (!find || !find.trim()) continue;
    const escaped = find.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    result = result.replace(new RegExp(escaped, 'gi'), replace);
  }
  return result;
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
    return sendJson(res, 200, { ok: true, service: 'LinkTranslator-Cloud' });
  }

  // POST /api/translate-url
  if (pathname === '/api/translate-url' && req.method === 'POST') {
    const startTime = Date.now();
    try {
      const body = await parseBody(req);
      const targetUrl = (body.url || '').trim();
      const sourceLang = body.sourceLang || 'auto';
      const targetLang = body.targetLang || 'th';
      const mode = body.mode || 'article';
      const style = body.style || 'novel';
      const geminiApiKey = (body.geminiApiKey || '').trim();
      const glossary = body.glossary || {};

      if (!targetUrl) {
        return sendJson(res, 400, { error: 'กรุณาวางลิงก์ที่ต้องการแปล' });
      }

      const { html, finalUrl } = await fetchWebPage(targetUrl);
      const extracted = extractHtmlContent(html);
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

      if (geminiApiKey) {
        try {
          translated = await translateWithLLM(toTranslate, geminiApiKey, style, glossary);
          engine = geminiApiKey.startsWith('gsk_') ? 'Groq (Llama-3.3-70B)' : 'Gemini 1.5 Flash';
        } catch (llmErr) {
          console.warn('LLM translate failed, fallback to Google:', llmErr.message);
        }
      }

      if (translated.length === 0) {
        try {
          translated = await translateWithGoogle(toTranslate, targetLang, sourceLang);
          engine = 'Google Translate';
        } catch (googleErr) {
          console.warn('Google failed, fallback to SimplyTranslate:', googleErr.message);
          translated = await translateWithSimplyTranslate(toTranslate, targetLang, sourceLang);
          engine = 'SimplyTranslate';
        }
      }

      let translatedTitle = '';
      let offset = 0;
      if (hasTitle && translated.length > 0) {
        translatedTitle = applyGlossary(translated[0], glossary);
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
        const trans = applyGlossary(rawTrans, glossary);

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

  // POST /api/translate-text
  if (pathname === '/api/translate-text' && req.method === 'POST') {
    const startTime = Date.now();
    try {
      const body = await parseBody(req);
      const text = (body.text || '').trim();
      const sourceLang = body.sourceLang || 'auto';
      const targetLang = body.targetLang || 'th';
      const style = body.style || 'novel';
      const geminiApiKey = (body.geminiApiKey || '').trim();
      const glossary = body.glossary || {};

      if (!text) {
        return sendJson(res, 400, { error: 'กรุณาใส่ข้อความที่ต้องการแปล' });
      }

      const rawLines = text.split(/\r?\n/).map(l => l.trim()).filter(l => l.length > 0);
      const paragraphs = rawLines.length > 0 ? rawLines : [text];

      let translated = [];
      let engine = 'Google Translate';

      if (geminiApiKey) {
        try {
          translated = await translateWithLLM(paragraphs, geminiApiKey, style, glossary);
          engine = geminiApiKey.startsWith('gsk_') ? 'Groq (Llama-3.3-70B)' : 'Gemini 1.5 Flash';
        } catch (llmErr) {
          console.warn('LLM translate failed, fallback to Google:', llmErr.message);
        }
      }

      if (translated.length === 0) {
        try {
          translated = await translateWithGoogle(paragraphs, targetLang, sourceLang);
          engine = 'Google Translate';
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
        const trans = applyGlossary(rawTrans, glossary);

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

  // Serve static files
  serveStatic(req, res, pathname);
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`==============================================`);
  console.log(`  Link Translator Cloud Server`);
  console.log(`  Port: ${PORT}`);
  console.log(`  Status: Running on 0.0.0.0:${PORT}`);
  console.log(`==============================================`);
});
