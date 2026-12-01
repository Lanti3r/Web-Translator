(function () {
  "use strict";

  const STORAGE_KEY_GEMINI = "linkTranslator.geminiKey";
  const STORAGE_KEY_HISTORY = "linkTranslator.history";
  const STORAGE_KEY_FONT = "linkTranslator.font";
  const STORAGE_KEY_GLOSSARY = "linkTranslator.glossary";

  const FONT_PRESETS = {
    mac: '"SF Pro Text", "SF Pro Display", "Sukhumvit Set", "Thonburi", "Inter", "Anuphan", -apple-system, BlinkMacSystemFont, sans-serif',
    ibm: '"IBM Plex Sans Thai", "IBM Plex Sans", "Segoe UI", "Noto Sans Thai", sans-serif'
  };

  const el = {
    tabUrl: document.getElementById("tabUrl"),
    tabText: document.getElementById("tabText"),
    urlInputGroup: document.getElementById("urlInputGroup"),
    textInputGroup: document.getElementById("textInputGroup"),
    extractModeField: document.getElementById("extractModeField"),
    translateForm: document.getElementById("translateForm"),
    urlInput: document.getElementById("urlInput"),
    directTextInput: document.getElementById("directTextInput"),
    pasteBtn: document.getElementById("pasteBtn"),
    extractOnlyBtn: document.getElementById("extractOnlyBtn"),
    translateBtn: document.getElementById("translateBtn"),
    translateTextBtn: document.getElementById("translateTextBtn"),
    sourceLang: document.getElementById("sourceLang"),
    targetLang: document.getElementById("targetLang"),
    swapLangBtn: document.getElementById("swapLangBtn"),
    extractMode: document.getElementById("extractMode"),
    translateStyle: document.getElementById("translateStyle"),
    toggleSettingsBtn: document.getElementById("toggleSettingsBtn"),
    settingsPanel: document.getElementById("settingsPanel"),
    fontSelect: document.getElementById("fontSelect"),
    geminiKeyInput: document.getElementById("geminiKeyInput"),
    clearKeyBtn: document.getElementById("clearKeyBtn"),
    statusBanner: document.getElementById("statusBanner"),
    statusText: document.getElementById("statusText"),
    errorBanner: document.getElementById("errorBanner"),
    errorText: document.getElementById("errorText"),
    resultSection: document.getElementById("resultSection"),
    resultTranslatedTitle: document.getElementById("resultTranslatedTitle"),
    resultOriginalTitle: document.getElementById("resultOriginalTitle"),
    badgeLang: document.getElementById("badgeLang"),
    badgeEngine: document.getElementById("badgeEngine"),
    badgeStats: document.getElementById("badgeStats"),
    sourceLinkAnchor: document.getElementById("sourceLinkAnchor"),
    viewSideBtn: document.getElementById("viewSideBtn"),
    viewOnlyBtn: document.getElementById("viewOnlyBtn"),
    sideBySideView: document.getElementById("sideBySideView"),
    translatedOnlyView: document.getElementById("translatedOnlyView"),
    copyOriginalBtn: document.getElementById("copyOriginalBtn"),
    copyTranslatedBtn: document.getElementById("copyTranslatedBtn"),
    downloadTxtBtn: document.getElementById("downloadTxtBtn"),
    toggleGlossaryBtn: document.getElementById("toggleGlossaryBtn"),
    glossaryPanel: document.getElementById("glossaryPanel"),
    glossaryFromInput: document.getElementById("glossaryFromInput"),
    glossaryToInput: document.getElementById("glossaryToInput"),
    addGlossaryBtn: document.getElementById("addGlossaryBtn"),
    clearGlossaryBtn: document.getElementById("clearGlossaryBtn"),
    glossaryList: document.getElementById("glossaryList"),
    prevChapterTopBtn: document.getElementById("prevChapterTopBtn"),
    nextChapterTopBtn: document.getElementById("nextChapterTopBtn"),
    chapterNavBottom: document.getElementById("chapterNavBottom"),
    prevChapterBottomBtn: document.getElementById("prevChapterBottomBtn"),
    nextChapterBottomBtn: document.getElementById("nextChapterBottomBtn"),
    historySection: document.getElementById("historySection"),
    historyList: document.getElementById("historyList"),
    clearHistoryBtn: document.getElementById("clearHistoryBtn")
  };

  let activeMode = "url"; // "url" | "text"
  let currentResult = null;
  let currentHasUrl = false;

  function init() {
    const savedFont = localStorage.getItem(STORAGE_KEY_FONT) || "mac";
    applyFontPreset(savedFont);
    if (el.fontSelect) {
      el.fontSelect.value = FONT_PRESETS[savedFont] ? savedFont : "mac";
      el.fontSelect.addEventListener("change", function () {
        const chosen = el.fontSelect.value;
        localStorage.setItem(STORAGE_KEY_FONT, chosen);
        applyFontPreset(chosen);
      });
    }

    const savedKey = localStorage.getItem(STORAGE_KEY_GEMINI) || "";
    el.geminiKeyInput.value = savedKey;

    el.toggleSettingsBtn.addEventListener("click", function () {
      el.settingsPanel.classList.toggle("hidden");
    });

    el.geminiKeyInput.addEventListener("input", function () {
      localStorage.setItem(STORAGE_KEY_GEMINI, el.geminiKeyInput.value.trim());
    });

    el.clearKeyBtn.addEventListener("click", function () {
      el.geminiKeyInput.value = "";
      localStorage.removeItem(STORAGE_KEY_GEMINI);
    });

    el.tabUrl.addEventListener("click", function () { switchInputTab("url"); });
    el.tabText.addEventListener("click", function () { switchInputTab("text"); });

    el.pasteBtn.addEventListener("click", async function () {
      try {
        const text = await navigator.clipboard.readText();
        if (text) {
          el.urlInput.value = text.trim();
          el.urlInput.focus();
        }
      } catch (_err) {
        showError("เบราว์เซอร์ไม่อนุญาตให้อ่านคลิปบอร์ดอัตโนมัติ กรุณากด Ctrl+V เพื่อวางลิงก์");
      }
    });

    document.querySelectorAll(".chip[data-url]").forEach(function (chip) {
      chip.addEventListener("click", function () {
        switchInputTab("url");
        el.urlInput.value = chip.getAttribute("data-url");
        runTranslation(false);
      });
    });

    el.swapLangBtn.addEventListener("click", function () {
      const src = el.sourceLang.value;
      const dst = el.targetLang.value;
      if (src === "auto") {
        el.sourceLang.value = dst;
        el.targetLang.value = dst === "th" ? "en" : "th";
      } else {
        el.sourceLang.value = dst;
        el.targetLang.value = src;
      }
    });

    el.translateForm.addEventListener("submit", function (e) {
      e.preventDefault();
      runTranslation(false);
    });
    if (el.extractOnlyBtn) {
      el.extractOnlyBtn.addEventListener("click", function () {
        runTranslation(true);
      });
    }

    el.viewSideBtn.addEventListener("click", function () { setResultView("side"); });
    el.viewOnlyBtn.addEventListener("click", function () { setResultView("only"); });

    el.copyOriginalBtn.addEventListener("click", copyOriginal);
    el.copyTranslatedBtn.addEventListener("click", copyTranslated);
    el.downloadTxtBtn.addEventListener("click", downloadResultTxt);
    el.toggleGlossaryBtn.addEventListener("click", function () {
      el.glossaryPanel.classList.toggle("hidden");
      if (!el.glossaryPanel.classList.contains("hidden")) {
        el.glossaryFromInput.focus();
      }
    });
    el.addGlossaryBtn.addEventListener("click", addGlossaryRule);
    el.glossaryToInput.addEventListener("keydown", function (e) {
      if (e.key === "Enter") {
        e.preventDefault();
        addGlossaryRule();
      }
    });
    el.glossaryFromInput.addEventListener("keydown", function (e) {
      if (e.key === "Enter") {
        e.preventDefault();
        el.glossaryToInput.focus();
      }
    });
    el.clearGlossaryBtn.addEventListener("click", function () {
      localStorage.removeItem(STORAGE_KEY_GLOSSARY);
      renderGlossary();
      rerenderCurrentResult();
    });
    el.prevChapterTopBtn.addEventListener("click", function () { goToChapterUrl(currentResult && currentResult.prevUrl); });
    el.nextChapterTopBtn.addEventListener("click", function () { goToChapterUrl(currentResult && currentResult.nextUrl); });
    el.prevChapterBottomBtn.addEventListener("click", function () { goToChapterUrl(currentResult && currentResult.prevUrl); });
    el.nextChapterBottomBtn.addEventListener("click", function () { goToChapterUrl(currentResult && currentResult.nextUrl); });
    el.clearHistoryBtn.addEventListener("click", function () {
      localStorage.removeItem(STORAGE_KEY_HISTORY);
      renderHistory();
    });

    renderGlossary();
    renderHistory();
  }

  function applyFontPreset(preset) {
    const stack = FONT_PRESETS[preset] || FONT_PRESETS.mac;
    document.documentElement.style.setProperty("--font-ui", stack);
  }

  function switchInputTab(mode) {
    activeMode = mode;
    const isUrl = mode === "url";

    el.tabUrl.classList.toggle("active", isUrl);
    el.tabText.classList.toggle("active", !isUrl);
    el.tabUrl.setAttribute("aria-selected", String(isUrl));
    el.tabText.setAttribute("aria-selected", String(!isUrl));

    el.urlInputGroup.classList.toggle("hidden", !isUrl);
    el.textInputGroup.classList.toggle("hidden", isUrl);
    el.extractModeField.classList.toggle("hidden", !isUrl);

    el.urlInput.required = isUrl;
  }

  async function runTranslation(extractOnlyFlag) {
    hideError();

    const extractOnly = extractOnlyFlag === true;
    const sourceLang = el.sourceLang.value;
    const targetLang = el.targetLang.value;
    const style = el.translateStyle ? el.translateStyle.value : "novel";
    const glossary = loadGlossary();
    const geminiApiKey = el.geminiKeyInput.value.trim();

    if (activeMode === "url") {
      const url = el.urlInput.value.trim();
      if (!url) {
        showError("กรุณาวางลิงก์ที่ต้องการแปล");
        return;
      }
      setLoading(true, extractOnly ? "กำลังดึงข้อความต้นฉบับจากลิงก์..." : "กำลังเปิดลิงก์ ดึงข้อความ และแปลภาษา...");
      try {
        const resp = await fetch("/api/translate-url", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            url: url,
            sourceLang: sourceLang,
            targetLang: targetLang,
            mode: el.extractMode.value,
            style: style,
            extractOnly: extractOnly,
            glossary: glossary,
            geminiApiKey: geminiApiKey
          })
        });
        const data = await resp.json();
        if (!resp.ok) {
          throw new Error(data.error || "ไม่สามารถแปลลิงก์นี้ได้");
        }
        renderResult(data, true);
        saveHistory({
          url: data.sourceUrl || url,
          title: data.translatedTitle || data.title || url,
          targetLang: targetLang,
          time: new Date().toLocaleString("th-TH")
        });
      } catch (err) {
        showError(err.message || "เกิดข้อผิดพลาดในการเชื่อมต่อ");
      } finally {
        setLoading(false);
      }
    } else {
      const text = el.directTextInput.value.trim();
      if (!text) {
        showError("กรุณาใส่ข้อความที่ต้องการแปล");
        return;
      }
      setLoading(true, "กำลังแปลข้อความ...");
      try {
        const resp = await fetch("/api/translate-text", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            text: text,
            sourceLang: sourceLang,
            targetLang: targetLang,
            style: style,
            glossary: glossary,
            geminiApiKey: geminiApiKey
          })
        });
        const data = await resp.json();
        if (!resp.ok) {
          throw new Error(data.error || "แปลข้อความไม่สำเร็จ");
        }
        renderResult(data, false);
      } catch (err) {
        showError(err.message || "เกิดข้อผิดพลาดในการเชื่อมต่อ");
      } finally {
        setLoading(false);
      }
    }
  }

  function renderResult(data, hasUrl) {
    currentResult = data;
    currentHasUrl = Boolean(hasUrl);
    el.resultSection.classList.remove("hidden");

    const rules = loadGlossary();
    if (currentHasUrl) {
      const displayTitle = applyGlossary(data.translatedTitle || data.title || "ผลการแปลจากลิงก์", rules);
      el.resultTranslatedTitle.textContent = displayTitle;
      el.resultOriginalTitle.textContent = data.title && data.translatedTitle && data.title !== data.translatedTitle
        ? "หัวข้อเดิม: " + data.title
        : "";
      el.sourceLinkAnchor.href = data.sourceUrl || "#";
      el.sourceLinkAnchor.classList.remove("hidden");
    } else {
      el.resultTranslatedTitle.textContent = "ผลการแปลข้อความ";
      el.resultOriginalTitle.textContent = "";
      el.sourceLinkAnchor.classList.add("hidden");
    }

    el.badgeLang.textContent = "ภาษา: " + (data.detectedLang || "auto") + " → " + (data.targetLang || "th");
    el.badgeEngine.textContent = "ระบบ: " + (data.engine || "Google Translate");
    const stats = data.stats || {};
    const sec = stats.elapsedMs ? (stats.elapsedMs / 1000).toFixed(2) : "0.00";
    el.badgeStats.textContent = (stats.paragraphCount || 0) + " ย่อหน้า · " + (stats.charCount || 0) + " ตัวอักษร · " + sec + " วิ";

    el.sideBySideView.innerHTML = "";
    el.translatedOnlyView.innerHTML = "";

    const paragraphs = Array.isArray(data.paragraphs) ? data.paragraphs : [];
    paragraphs.forEach(function (pair) {
      const replacedText = applyGlossary(pair.translated || "", rules);

      const card = document.createElement("div");
      card.className = "para-pair";

      const origCol = document.createElement("div");
      const origLabel = document.createElement("div");
      origLabel.className = "para-col-label";
      origLabel.textContent = "ต้นฉบับ";
      const origText = document.createElement("div");
      origText.className = "para-original";
      origText.textContent = pair.original || "";
      origCol.appendChild(origLabel);
      origCol.appendChild(origText);

      const transCol = document.createElement("div");
      const transLabel = document.createElement("div");
      transLabel.className = "para-col-label";
      transLabel.textContent = "คำแปล";
      const transText = document.createElement("div");
      transText.className = "para-translated";
      transText.textContent = replacedText;
      transCol.appendChild(transLabel);
      transCol.appendChild(transText);

      card.appendChild(origCol);
      card.appendChild(transCol);
      el.sideBySideView.appendChild(card);

      const node = createWebLayoutElement(replacedText, pair.tag || "p");
      if (node) {
        el.translatedOnlyView.appendChild(node);
      }
    });

    setResultView("only");
    updateChapterNavButtons(currentHasUrl ? data : null);
  }

  function rerenderCurrentResult() {
    if (!currentResult) return;
    renderResult(currentResult, currentHasUrl);
  }

  function loadGlossary() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY_GLOSSARY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch (_e) {
      return [];
    }
  }

  function saveGlossary(rules) {
    localStorage.setItem(STORAGE_KEY_GLOSSARY, JSON.stringify(rules));
  }

  function addGlossaryRule() {
    const from = el.glossaryFromInput.value.trim();
    const to = el.glossaryToInput.value.trim();
    if (!from) return;

    const rules = loadGlossary().filter(function (r) { return r.from !== from; });
    rules.push({ from: from, to: to });
    saveGlossary(rules);

    el.glossaryFromInput.value = "";
    el.glossaryToInput.value = "";
    el.glossaryFromInput.focus();

    renderGlossary();
    rerenderCurrentResult();
  }

  function removeGlossaryRule(from) {
    const rules = loadGlossary().filter(function (r) { return r.from !== from; });
    saveGlossary(rules);
    renderGlossary();
    rerenderCurrentResult();
  }

  function renderGlossary() {
    const rules = loadGlossary();
    el.toggleGlossaryBtn.textContent = rules.length > 0 ? "✏️ แก้คำ (" + rules.length + ")" : "✏️ แก้คำ";
    el.glossaryList.innerHTML = "";

    rules.forEach(function (rule) {
      const chip = document.createElement("span");
      chip.className = "glossary-chip";

      const text = document.createElement("span");
      text.textContent = rule.from + " → " + rule.to;

      const del = document.createElement("button");
      del.type = "button";
      del.className = "glossary-chip-del";
      del.textContent = "×";
      del.title = "ลบคำนี้";
      del.addEventListener("click", function () {
        removeGlossaryRule(rule.from);
      });

      chip.appendChild(text);
      chip.appendChild(del);
      el.glossaryList.appendChild(chip);
    });
  }

  function applyGlossary(text, rules) {
    if (!text || !Array.isArray(rules) || rules.length === 0) return text;
    const sorted = rules.slice().sort(function (a, b) {
      return (b.from || "").length - (a.from || "").length;
    });
    let out = text;
    sorted.forEach(function (rule) {
      if (rule.from) {
        out = out.split(rule.from).join(rule.to || "");
      }
    });
    return out;
  }

  function updateChapterNavButtons(data) {
    const prevUrl = data && data.prevUrl ? data.prevUrl : "";
    const nextUrl = data && data.nextUrl ? data.nextUrl : "";
    const hasAny = Boolean(prevUrl || nextUrl);

    el.prevChapterTopBtn.classList.toggle("hidden", !prevUrl);
    el.nextChapterTopBtn.classList.toggle("hidden", !nextUrl);

    el.chapterNavBottom.classList.toggle("hidden", !hasAny);
    el.prevChapterBottomBtn.disabled = !prevUrl;
    el.nextChapterBottomBtn.disabled = !nextUrl;
    el.prevChapterBottomBtn.title = prevUrl || "ไม่พบลิงก์ตอนก่อนหน้า";
    el.nextChapterBottomBtn.title = nextUrl || "ไม่พบลิงก์ตอนต่อไป";
  }

  function goToChapterUrl(targetUrl) {
    if (!targetUrl) return;
    switchInputTab("url");
    el.urlInput.value = targetUrl;
    window.scrollTo({ top: 0, behavior: "smooth" });
    runTranslation(false);
  }

  function createWebLayoutElement(text, tag) {
    const clean = (text || "").trim();
    if (!clean) return null;

    const norm = (tag || "p").toLowerCase();
    let elem;
    if (norm === "h1") {
      elem = document.createElement("h2");
      elem.className = "web-h1";
    } else if (norm === "h2") {
      elem = document.createElement("h3");
      elem.className = "web-h2";
    } else if (norm === "h3" || norm === "h4" || norm === "h5" || norm === "h6") {
      elem = document.createElement("h4");
      elem.className = "web-h3";
    } else if (norm === "li") {
      elem = document.createElement("div");
      elem.className = "web-li";
    } else if (norm === "blockquote") {
      elem = document.createElement("blockquote");
      elem.className = "web-quote";
    } else if (norm === "pre") {
      elem = document.createElement("pre");
      elem.className = "web-pre";
    } else {
      elem = document.createElement("p");
      elem.className = "web-p";
    }
    elem.textContent = clean;
    return elem;
  }

  function setResultView(view) {
    const isSide = view === "side";
    el.viewSideBtn.classList.toggle("active", isSide);
    el.viewOnlyBtn.classList.toggle("active", !isSide);
    el.sideBySideView.classList.toggle("hidden", !isSide);
    el.translatedOnlyView.classList.toggle("hidden", isSide);
    el.resultOriginalTitle.classList.toggle("hidden", !isSide || !el.resultOriginalTitle.textContent);
  }

  function fallbackCopyText(text) {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.top = "0";
    ta.style.left = "-9999px";
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    ta.setSelectionRange(0, text.length);
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch (_e) {
      ok = false;
    }
    document.body.removeChild(ta);
    return ok;
  }

  async function copyToClipboard(text, btn) {
    if (!text) {
      showError("ไม่มีข้อความสำหรับคัดลอก");
      return;
    }

    let copied = false;
    if (navigator.clipboard && window.isSecureContext) {
      try {
        await navigator.clipboard.writeText(text);
        copied = true;
      } catch (_err) {
        copied = fallbackCopyText(text);
      }
    } else {
      copied = fallbackCopyText(text);
    }

    if (copied) {
      const old = btn.textContent;
      btn.textContent = "✅ คัดลอกแล้ว!";
      setTimeout(function () { btn.textContent = old; }, 1600);
    } else {
      showError("เบราว์เซอร์บล็อกการคัดลอกอัตโนมัติ กรุณากด Ctrl+C เพื่อคัดลอก");
    }
  }

  async function copyTranslated() {
    if (!currentResult) return;
    await copyToClipboard(buildPlainTranslationText(currentResult), el.copyTranslatedBtn);
  }

  async function copyOriginal() {
    if (!currentResult) return;
    await copyToClipboard(buildPlainOriginalText(currentResult), el.copyOriginalBtn);
  }

  function downloadResultTxt() {
    if (!currentResult) return;
    const text = buildPlainTranslationText(currentResult);
    const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "translated-link.txt";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  function buildPlainText(data, useOriginal) {
    const rules = useOriginal ? [] : loadGlossary();
    const parts = [];
    const title = useOriginal ? data.title : data.translatedTitle;
    if (title) parts.push(useOriginal ? title : applyGlossary(title, rules));

    const items = Array.isArray(data.paragraphs) ? data.paragraphs : [];
    if (items.length > 0) {
      if (parts.length > 0) parts.push("");
      items.forEach(function (pair) {
        const raw = ((useOriginal ? pair.original : pair.translated) || "").trim();
        const text = useOriginal ? raw : applyGlossary(raw, rules);
        if (!text) return;
        parts.push(pair.tag === "li" ? "• " + text : text);
      });
    } else {
      const fullText = useOriginal ? data.fullOriginal : data.fullTranslated;
      if (fullText) {
        if (parts.length > 0) parts.push("");
        parts.push(useOriginal ? fullText : applyGlossary(fullText, rules));
      }
    }
    return parts.join("\n\n");
  }

  function buildPlainTranslationText(data) {
    return buildPlainText(data, false);
  }

  function buildPlainOriginalText(data) {
    return buildPlainText(data, true);
  }

  function saveHistory(entry) {
    let list = loadHistory();
    list = list.filter(function (item) {
      return !(item.url === entry.url && item.targetLang === entry.targetLang);
    });
    list.unshift(entry);
    if (list.length > 10) list = list.slice(0, 10);
    localStorage.setItem(STORAGE_KEY_HISTORY, JSON.stringify(list));
    renderHistory();
  }

  function loadHistory() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY_HISTORY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch (_e) {
      return [];
    }
  }

  function renderHistory() {
    const list = loadHistory();
    el.historyList.innerHTML = "";
    if (list.length === 0) {
      el.historySection.classList.add("hidden");
      return;
    }

    el.historySection.classList.remove("hidden");
    list.forEach(function (item) {
      const li = document.createElement("li");
      li.className = "history-item";

      const left = document.createElement("div");
      const title = document.createElement("div");
      title.className = "history-title";
      title.textContent = item.title || item.url;
      const url = document.createElement("div");
      url.className = "history-url";
      url.textContent = item.url;
      left.appendChild(title);
      left.appendChild(url);

      const badge = document.createElement("span");
      badge.className = "badge";
      badge.textContent = "→ " + item.targetLang;

      li.appendChild(left);
      li.appendChild(badge);
      li.addEventListener("click", function () {
        switchInputTab("url");
        el.urlInput.value = item.url;
        el.targetLang.value = item.targetLang;
        runTranslation(false);
      });

      el.historyList.appendChild(li);
    });
  }

  function setLoading(isLoading, message) {
    el.translateBtn.disabled = isLoading;
    if (el.extractOnlyBtn) el.extractOnlyBtn.disabled = isLoading;
    el.translateTextBtn.disabled = isLoading;
    el.statusBanner.classList.toggle("hidden", !isLoading);
    if (message) el.statusText.textContent = message;
  }

  function showError(message) {
    el.errorText.textContent = message;
    el.errorBanner.classList.remove("hidden");
    if (message && (message.indexOf("429") >= 0 || message.indexOf("401") >= 0 || message.indexOf("403") >= 0 || message.indexOf("Key") >= 0)) {
      el.settingsPanel.classList.remove("hidden");
    }
  }

  function hideError() {
    el.errorBanner.classList.add("hidden");
  }

  init();
})();
