<!DOCTYPE html>
<html lang="th">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Link Translator — แปลข้อความจากลิงก์เว็บ</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Anuphan:wght@400;500;600;700&family=IBM+Plex+Sans+Thai:wght@400;500;600;700&family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet" />
  <link rel="stylesheet" href="/styles.css?v=3" />
</head>
<body>
  <div class="app-shell">
    <header class="topbar">
      <div class="brand">
        <div class="brand-icon" aria-hidden="true">🌐</div>
        <div>
          <h1>Link Translator</h1>
          <p class="subtitle">วางลิงก์เว็บเพื่อดึงข้อความและแปลภาษาอัตโนมัติ</p>
        </div>
      </div>
      <div class="topbar-actions">
        <button id="toggleSettingsBtn" class="btn btn-ghost" type="button">⚙️ ตั้งค่าเพิ่มเติม</button>
      </div>
    </header>

    <section id="settingsPanel" class="card settings-panel hidden">
      <div class="settings-header">
        <div>
          <h3>ตั้งค่าระบบแปลภาษาเพิ่มเติม</h3>
          <p class="muted">หากไม่ใส่ Key จะแปลด้วย Google (ตรงตัว) · แนะนำใส่ <strong>Groq Key</strong> หรือ <strong>OpenRouter Key</strong> (ฟรี 100% ไม่ต้องผูกบัตร) เพื่อให้อ่านสนุกเหมือน AI แปลนิยายมืออาชีพ</p>
        </div>
        <button id="clearKeyBtn" class="btn btn-ghost btn-sm" type="button">ล้าง Key</button>
      </div>
      <div class="settings-row">
        <label for="fontSelect">รูปแบบฟอนต์ (Font)</label>
        <select id="fontSelect">
          <option value="mac" selected>Mac Style (SF Pro / Sukhumvit Set / Inter + Anuphan)</option>
          <option value="ibm">IBM Plex Sans Thai</option>
        </select>
      </div>
      <div class="settings-row" style="margin-top: 12px;">
        <label for="geminiKeyInput">
          AI API Key (
          <a href="https://console.groq.com/keys" target="_blank" rel="noopener noreferrer" style="color: var(--accent);">ขอ Groq Key ฟรี ↗</a>
          ·
          <a href="https://openrouter.ai/keys" target="_blank" rel="noopener noreferrer" style="color: var(--accent);">ขอ OpenRouter Key ฟรี ↗</a>
          )
        </label>
        <input id="geminiKeyInput" type="password" placeholder="gsk_... (Groq), sk-or-... (OpenRouter), หรือ AIza... (Gemini)" autocomplete="off" />
      </div>
    </section>

    <main class="main-content">
      <section class="card control-card">
        <div class="mode-tabs" role="tablist">
          <button id="tabUrl" class="tab-btn active" type="button" role="tab" aria-selected="true">🔗 แปลจากลิงก์ (URL)</button>
          <button id="tabText" class="tab-btn" type="button" role="tab" aria-selected="false">📝 แปลข้อความโดยตรง</button>
        </div>

        <form id="translateForm">
          <div id="urlInputGroup" class="input-block">
            <label for="urlInput" class="sr-only">URL ของหน้าเว็บ</label>
            <div class="url-row">
              <input id="urlInput" type="url" inputmode="url" placeholder="วางลิงก์ที่นี่ เช่น https://en.wikipedia.org/wiki/Artificial_intelligence" required />
              <button id="pasteBtn" class="btn btn-secondary" type="button" title="วางจากคลิปบอร์ด">วางลิงก์</button>
              <button id="extractOnlyBtn" class="btn btn-secondary" type="button" title="ดึงเฉพาะข้อความต้นฉบับโดยไม่แปล">📄 ดึงต้นฉบับ</button>
              <button id="translateBtn" class="btn btn-primary" type="submit">แปลภาษา</button>
            </div>
            <div class="sample-links">
              <span class="muted">ตัวอย่างลิงก์:</span>
              <button type="button" class="chip" data-url="https://en.wikipedia.org/wiki/Translation">Wikipedia: Translation</button>
              <button type="button" class="chip" data-url="https://www.python.org/about/">Python.org About</button>
              <button type="button" class="chip" data-url="https://example.com/">Example.com</button>
            </div>
          </div>

          <div id="textInputGroup" class="input-block hidden">
            <label for="directTextInput" class="sr-only">ข้อความที่ต้องการแปล</label>
            <textarea id="directTextInput" rows="5" placeholder="วางข้อความที่ต้องการแปลที่นี่..."></textarea>
            <div class="text-submit-row">
              <button id="translateTextBtn" class="btn btn-primary" type="submit">แปลข้อความ</button>
            </div>
          </div>

          <div class="options-grid">
            <div class="field">
              <label for="sourceLang">ภาษาต้นฉบับ</label>
              <select id="sourceLang">
                <option value="auto" selected>ตรวจจับอัตโนมัติ (Auto)</option>
                <option value="en">อังกฤษ (English)</option>
                <option value="th">ไทย (Thai)</option>
                <option value="ja">ญี่ปุ่น (Japanese)</option>
                <option value="zh-CN">จีนตัวย่อ (Chinese Simplified)</option>
                <option value="zh-TW">จีนตัวเต็ม (Chinese Traditional)</option>
                <option value="ko">เกาหลี (Korean)</option>
                <option value="fr">ฝรั่งเศส (French)</option>
                <option value="de">เยอรมัน (German)</option>
                <option value="es">สเปน (Spanish)</option>
                <option value="vi">เวียดนาม (Vietnamese)</option>
              </select>
            </div>

            <button id="swapLangBtn" class="btn btn-ghost btn-swap" type="button" title="สลับภาษา">⇄</button>

            <div class="field">
              <label for="targetLang">แปลเป็นภาษา</label>
              <select id="targetLang">
                <option value="th" selected>ไทย (Thai)</option>
                <option value="en">อังกฤษ (English)</option>
                <option value="ja">ญี่ปุ่น (Japanese)</option>
                <option value="zh-CN">จีนตัวย่อ (Chinese Simplified)</option>
                <option value="zh-TW">จีนตัวเต็ม (Chinese Traditional)</option>
                <option value="ko">เกาหลี (Korean)</option>
                <option value="fr">ฝรั่งเศส (French)</option>
                <option value="de">เยอรมัน (German)</option>
                <option value="es">สเปน (Spanish)</option>
                <option value="vi">เวียดนาม (Vietnamese)</option>
              </select>
            </div>

            <div class="field" id="extractModeField">
              <label for="extractMode">โหมดดึงข้อความ</label>
              <select id="extractMode">
                <option value="article" selected>เฉพาะเนื้อหาหลัก (แนะนำ)</option>
                <option value="full">ข้อความทั้งหน้าเว็บ</option>
              </select>
            </div>

            <div class="field">
              <label for="translateStyle">สไตล์การแปล</label>
              <select id="translateStyle">
                <option value="novel" selected>แปลนิยาย (สำนวนสละสลวย)</option>
                <option value="standard">ทั่วไป / บทความ</option>
              </select>
            </div>
          </div>
        </form>
      </section>

      <div id="statusBanner" class="status-banner hidden" role="status">
        <div class="spinner"></div>
        <span id="statusText">กำลังดึงข้อมูลจากลิงก์และแปลภาษา...</span>
      </div>

      <div id="errorBanner" class="error-banner hidden" role="alert">
        <span id="errorText"></span>
      </div>

      <section id="resultSection" class="card result-card hidden">
        <div class="result-header">
          <div class="result-title-group">
            <h2 id="resultTranslatedTitle">หัวข้อที่แปลแล้ว</h2>
            <p id="resultOriginalTitle" class="muted"></p>
            <div class="meta-badges">
              <span id="badgeLang" class="badge"></span>
              <span id="badgeEngine" class="badge"></span>
              <span id="badgeStats" class="badge"></span>
              <a id="sourceLinkAnchor" class="badge badge-link hidden" target="_blank" rel="noopener noreferrer">เปิดลิงก์ต้นฉบับ ↗</a>
            </div>
          </div>

          <div class="result-actions">
            <div class="view-toggle">
              <button id="viewOnlyBtn" class="btn btn-sm active" type="button">เรียงตามหน้าเว็บ (เฉพาะคำแปล)</button>
              <button id="viewSideBtn" class="btn btn-sm" type="button">เทียบต้นฉบับ</button>
            </div>
            <button id="prevChapterTopBtn" class="btn btn-secondary btn-sm hidden" type="button">◀ ตอนก่อนหน้า</button>
            <button id="nextChapterTopBtn" class="btn btn-primary btn-sm hidden" type="button">ตอนต่อไป ▶</button>
            <button id="toggleGlossaryBtn" class="btn btn-secondary btn-sm" type="button">✏️ แก้คำ</button>
            <button id="copyOriginalBtn" class="btn btn-secondary btn-sm" type="button">📄 คัดลอกต้นฉบับ (EN)</button>
            <button id="copyTranslatedBtn" class="btn btn-secondary btn-sm" type="button">📋 คัดลอกคำแปล</button>
            <button id="downloadTxtBtn" class="btn btn-secondary btn-sm" type="button">💾 ดาวน์โหลด .txt</button>
          </div>
        </div>

        <div id="glossaryPanel" class="glossary-panel hidden">
          <div class="glossary-head">
            <div>
              <strong>✏️ แก้คำอัตโนมัติ (จำค่าไว้ใช้กับตอนต่อไปด้วย)</strong>
              <span class="muted">พิมพ์คำที่อยากเปลี่ยนแล้วกดเพิ่ม ระบบจะแก้ให้ทันที</span>
            </div>
            <button id="clearGlossaryBtn" class="btn btn-ghost btn-sm" type="button">ล้างทั้งหมด</button>
          </div>
          <div class="glossary-form">
            <input id="glossaryFromInput" type="text" placeholder="คำเดิม เช่น ท่าโอนิ" />
            <span class="glossary-arrow">→</span>
            <input id="glossaryToInput" type="text" placeholder="เปลี่ยนเป็น เช่น ทาโอเนีย" />
            <button id="addGlossaryBtn" class="btn btn-primary btn-sm" type="button">+ เพิ่มคำ</button>
          </div>
          <div id="glossaryList" class="glossary-list"></div>
        </div>

        <div id="translatedOnlyView" class="translated-only"></div>
        <div id="sideBySideView" class="paragraphs-list hidden"></div>

        <div id="chapterNavBottom" class="chapter-nav-bottom hidden">
          <button id="prevChapterBottomBtn" class="btn btn-secondary" type="button">◀ ตอนก่อนหน้า</button>
          <button id="nextChapterBottomBtn" class="btn btn-primary" type="button">ตอนต่อไป ▶</button>
        </div>
      </section>

      <section id="historySection" class="card history-card hidden">
        <div class="history-header">
          <h3>ประวัติการแปลล่าสุด</h3>
          <button id="clearHistoryBtn" class="btn btn-ghost btn-sm" type="button">ล้างประวัติ</button>
        </div>
        <ul id="historyList" class="history-list"></ul>
      </section>
    </main>
  </div>

  <script src="/app.js?v=3"></script>
</body>
</html>
