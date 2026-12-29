/* Рацион — сканер штрихкодов: камера (ZXing), экраны продукта, ручной ввод,
   создание/правка продукта. Загружается лениво (см. loadScanner в app.js).
   Использует глобали app.js: db, S, meal, M, esc, push, done, save, alertDlg.
   Чистая логика — в barcode-core.js и product-lookup.js. */
(function () {
  'use strict';
  const Core = window.RacionCore;
  const Lookup = window.RacionLookup;

  /* ———————————— состояние ———————————— */
  let scanEl = null, videoEl = null, controls = null, reader = null;
  let torchTrack = null, torchOn = false;
  let isOpen = false, processing = false, session = 0, lookupTok = 0, pruned = false;
  let curCode = null, curProd = null, curResult = null, formMode = 'create';
  let pipe = null;

  const sleep = ms => new Promise(r => setTimeout(r, ms));

  /* ———————————— IndexedDB: store `products` (создаётся миграцией в app.js) ———————————— */
  function cacheGet(code) {
    return new Promise(resolve => {
      if (!db || !db.objectStoreNames.contains('products')) return resolve(null);
      try {
        const req = db.transaction('products', 'readonly').objectStore('products').get(code);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
      } catch (e) { resolve(null); }
    });
  }
  function cachePut(rec) {
    return new Promise(resolve => {
      if (!db || !db.objectStoreNames.contains('products')) return resolve(false);
      try {
        const tx = db.transaction('products', 'readwrite');
        tx.objectStore('products').put(rec);
        tx.oncomplete = () => resolve(true);
        tx.onerror = tx.onabort = () => resolve(false);
      } catch (e) { resolve(false); }
    });
  }
  /* Очистка: удаляем только истёкшие «не найдено». Свои продукты и правки не трогаем. */
  function pruneNegatives() {
    if (pruned || !db || !db.objectStoreNames.contains('products')) return;
    pruned = true;
    try {
      const now = Date.now();
      const tx = db.transaction('products', 'readwrite');
      const cur = tx.objectStore('products').openCursor();
      cur.onsuccess = () => {
        const c = cur.result;
        if (!c) return;
        const v = c.value;
        if (v.negative && (v.negativeUntil || 0) < now) c.delete();
        c.continue();
      };
    } catch (e) { /* не критично */ }
  }
  function getPipe() {
    if (!pipe) {
      pipe = Lookup.create({
        fetch: (url, opts) => fetch(url, opts),
        cache: { get: cacheGet, put: cachePut },
        timeoutMs: 10000, attempts: 3, minGap: 1100
      });
    }
    return pipe;
  }

  /* ———————————— вспомогательное ———————————— */
  const esc2 = s => esc(s == null ? '' : s);
  function displayName(p) {
    const n = p.name || '';
    return p.brand && !n.includes(p.brand) ? n + ', ' + p.brand : n;
  }
  function unitOf(p) { return p && p.basis === '100ml' ? 'мл' : 'г'; }
  function view(rec) { return Core.applyUserEdits(rec); }
  function vibrate(ms) { try { navigator.vibrate && navigator.vibrate(ms); } catch (e) {} }

  /* Ошибки: только понятные тексты, без сырого JSON/кодов API */
  const ERR = {
    offline: ['Нет подключения', 'Проверьте интернет и повторите. Продукты, которые вы уже сканировали, открываются и без сети.'],
    timeout: ['База не ответила', 'Превышено время ожидания. Повторите попытку.'],
    ratelimit: ['Слишком много запросов', 'База временно ограничила запросы. Подождите около минуты и повторите.'],
    server: ['База временно недоступна', 'Открытая база продуктов сейчас не отвечает. Попробуйте позже или создайте продукт вручную.'],
    unknown: ['Не удалось получить данные', 'Что-то пошло не так. Повторите попытку или создайте продукт вручную.'],
    denied: ['Доступ к камере запрещён', 'Разрешите доступ к камере в настройках браузера или введите штрихкод вручную.'],
    nocamera: ['Камера не найдена', 'На этом устройстве нет доступной камеры. Введите штрихкод вручную.'],
    busy: ['Камера занята', 'Камеру использует другое приложение. Закройте его и повторите или введите код вручную.'],
    insecure: ['Камера недоступна', 'Камера работает только по защищённому соединению (HTTPS). Откройте Рацион по защищённому адресу.'],
    lib: ['Не удалось подготовить сканер', 'Проверьте подключение и повторите попытку. Ввод штрихкода вручную доступен всегда.']
  };
    const INVALID_TEXT = {
    empty: 'Введите штрихкод.', notdigits: 'Штрихкод содержит только цифры.',
    length: 'Штрихкод должен содержать 8, 12, 13 или 14 цифр.', checksum: 'Контрольная цифра не совпадает — проверьте номер.',
    unknown: 'Неверный формат штрихкода.'
  };

  /* ———————————— камера ———————————— */
  function loadZxing() {
    if (window.ZXing) return Promise.resolve();
    if (loadZxing.p) return loadZxing.p;
    loadZxing.p = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'vendor/zxing/zxing.library.min.js';
      s.onload = () => (window.ZXing ? resolve() : reject(new Error('zxing')));
      s.onerror = () => { loadZxing.p = null; reject(new Error('zxing')); };
      document.head.appendChild(s);
    });
    return loadZxing.p;
  }
  function pickRear(devices) {
    if (!devices || !devices.length) return undefined;
    const rear = devices.find(d => /back|rear|environment|задн|тыл/i.test(d.label || ''));
    return (rear || devices[devices.length - 1]).deviceId;   // на телефонах тыловая обычно последняя
  }
  function hintsMap() {
    const Z = window.ZXing;
    const h = new Map();
    h.set(Z.DecodeHintType.POSSIBLE_FORMATS, [Z.BarcodeFormat.EAN_13, Z.BarcodeFormat.EAN_8, Z.BarcodeFormat.UPC_A, Z.BarcodeFormat.UPC_E]);
    return h;
  }
  async function startCamera() {
    stopCamera();
    processing = false;
    const my = ++session;
    if (!window.isSecureContext || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      showError({ category: 'insecure' }); return;
    }
    showCamera();
    try { await loadZxing(); } catch (e) { if (my === session) showError({ category: 'lib' }); return; }
    if (my !== session) return;
    videoEl = document.getElementById('scanVideo');
    if (!videoEl) return;
    let ctl = null;
    try {
      reader = new window.ZXing.BrowserMultiFormatReader(hintsMap(), 200);   // ~5 кадров/с: достаточно и бережёт батарею
      try {
        ctl = await reader.decodeFromConstraints({ video: { facingMode: { ideal: 'environment' } }, audio: false }, videoEl, onDecode);
      } catch (err) {
        if (my !== session) { stopCamera(); return; }
        if (err && err.name === 'OverconstrainedError') {
          const devs = await reader.listVideoInputDevices().catch(() => []);
          ctl = await reader.decodeFromVideoDevice(pickRear(devs), videoEl, onDecode);
        } else throw err;
      }
    } catch (err) {
      if (my !== session) { stopCamera(); return; }
      handleCameraError(err); return;
    }
    if (my !== session) { try { ctl && ctl.stop(); } catch (e) {} stopCamera(); return; }
    controls = ctl;
    setupTorch();
    setStatus('Наведите камеру на штрихкод');
  }
  function handleCameraError(err) {
    stopCamera();
    const n = err && err.name;
    if (n === 'NotAllowedError' || n === 'SecurityError') showError({ category: 'denied' });
    else if (n === 'NotFoundError' || n === 'DevicesNotFoundError') showError({ category: 'nocamera' });
    else if (n === 'NotReadableError' || n === 'TrackStartError') showError({ category: 'busy' });
    else showError({ category: 'unknown' });
  }
  function setupTorch() {
    try {
      const s = videoEl && videoEl.srcObject;
      const t = s && s.getVideoTracks && s.getVideoTracks()[0];
      const caps = t && t.getCapabilities && t.getCapabilities();
      if (caps && caps.torch) {
        torchTrack = t;
        const b = document.getElementById('torchBtn');
        if (b) b.hidden = false;
      }
    } catch (e) { /* фонарика нет — кнопка остаётся скрытой */ }
  }
  async function toggleTorch() {
    if (!torchTrack) return;
    const next = !torchOn;
    try {
      await torchTrack.applyConstraints({ advanced: [{ torch: next }] });
      torchOn = next;
      const b = document.getElementById('torchBtn');
      if (b) { b.classList.toggle('on', torchOn); b.setAttribute('aria-pressed', String(torchOn)); }
    } catch (e) {
      torchTrack = null;
      const b = document.getElementById('torchBtn'); if (b) b.hidden = true;
    }
  }
  /* Освобождение камеры: останавливаем декодер и ВСЕ треки потока. */
  function stopCamera() {
    try { controls && controls.stop(); } catch (e) {}
    controls = null;
    try {
      const s = videoEl && videoEl.srcObject;
      if (s && s.getTracks) s.getTracks().forEach(t => { try { t.stop(); } catch (e) {} });
      if (videoEl) videoEl.srcObject = null;
    } catch (e) {}
    try { reader && reader.reset(); } catch (e) {}
    reader = null; torchTrack = null; torchOn = false;
  }
  function onDecode(result) {
    if (!result || processing || !isOpen) return;
    const v = Core.validateBarcode(result.getText());
    if (!v.ok) return;                       // неверный кадр — молча ждём следующий
    processing = true;
    leaveCamera();
    vibrate(25);
    startLookup(v.code);
  }
  function setStatus(t) { const s = document.getElementById('scanStatus'); if (s) s.textContent = t; }

  /* ———————————— поток: распознавание → поиск → экран ———————————— */
  function startLookup(code) {
    curCode = code;
    const tok = ++lookupTok;
    showRecognized(code);
    Promise.all([getPipe().lookup(code), sleep(450)])
      .then(([res]) => { if (tok === lookupTok && isOpen) handleResult(res); })
      .catch(() => { if (tok === lookupTok && isOpen) showError({ category: 'unknown' }); });
  }
  function handleResult(res) {
    curResult = res;
    if (res.status === 'ok') { curProd = view(res.product); showProduct(curProd, res); }
    else if (res.status === 'notfound') { curProd = null; showNotFound(); }
    else if (res.status === 'invalid') showManual(res.reason);
    else { curProd = null; showError({ category: res.category || 'unknown', retryAfter: res.retryAfter }); }
  }
  function openBarcodeScanner(opt) {
    opt = opt || {};
    if (isOpen) return;
    isOpen = true; processing = false; curCode = null; curProd = null; curResult = null;
    pruneNegatives();
    ensureEl();
    scanEl.hidden = false;
    if (opt.mode === 'manual') showManual();
    else startCamera();
  }
  /* Уход с экрана камеры: отменяем незавершённый запуск (его поток будет остановлен). */
  function leaveCamera() {
    session++;
    processing = false;
    stopCamera();
  }
  function closeScanner() {
    session++; lookupTok++;
    stopCamera();
    if (scanEl) { scanEl.hidden = true; scanEl.innerHTML = ''; }
    isOpen = false; processing = false; curProd = null;
  }

  /* ———————————— разметка ———————————— */
  const ICON = {
    close: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5l14 14M19 5L5 19"/></svg>',
    torch: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 3h8l-2 6h3l-7 12 2-8H8z"/></svg>',
    check: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
    bar: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7v10M8 5v14M12 8v8M16 4v16M20 7v10"/></svg>',
    food: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3v8a3 3 0 0 0 6 0V3M9 3v18M17 3c-1.5 0-3 2-3 5s1 4 3 4v9"/></svg>',
    warn: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4L2.5 20h19L12 4zM12 10v5M12 18.2v.2"/></svg>',
    edit: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4zM14 6l4 4"/></svg>'
  };
  function ensureEl() {
    if (scanEl) return scanEl;
    scanEl = document.createElement('div');
    scanEl.id = 'scan';
    scanEl.className = 'scan-root';
    scanEl.hidden = true;
    scanEl.setAttribute('role', 'dialog');
    scanEl.setAttribute('aria-modal', 'true');
    scanEl.setAttribute('aria-label', 'Сканирование штрихкода');
    scanEl.addEventListener('click', onClick);
    scanEl.addEventListener('input', onInput);
    scanEl.addEventListener('keydown', onKey);
    document.body.appendChild(scanEl);
    return scanEl;
  }
  function paint(html) { ensureEl(); scanEl.innerHTML = html; }
  function topbar(title) {
    return `<header class="scan-topbar">
      <button class="ibtn" data-act="close" aria-label="Закрыть">${ICON.close}</button>
      <div class="scan-title">${esc2(title)}</div>
      <span class="scan-tb-spacer" aria-hidden="true"></span>
    </header>`;
  }

  function showCamera() {
    paint(`<div class="scan-cam">
      <video id="scanVideo" playsinline muted autoplay disablepictureinpicture></video>
      <div class="scan-vignette" aria-hidden="true"></div>
      <header class="scan-topbar">
        <button class="ibtn" data-act="close" aria-label="Закрыть">${ICON.close}</button>
        <div class="scan-title">Сканер штрихкода</div>
        <button class="ibtn" id="torchBtn" data-act="torch" hidden aria-pressed="false" aria-label="Фонарик">${ICON.torch}</button>
      </header>
      <div class="scan-frame" id="scanFrame" aria-hidden="true">
        <span class="sf-c sf-tl"></span><span class="sf-c sf-tr"></span><span class="sf-c sf-bl"></span><span class="sf-c sf-br"></span>
        <div class="scan-line"></div>
      </div>
      <div class="scan-hint">Наведите камеру на штрихкод продукта — распознавание автоматическое</div>
      <div class="scan-bottom">
        <div id="scanStatus" class="scan-status" aria-live="polite">Запускаем камеру…</div>
        <button class="btn scan-manual" data-act="manual">Ввести код вручную</button>
      </div>
    </div>`);
  }

  function showRecognized(code) {
    paint(`<div class="scan-cam scan-cam-ok">
      ${topbar('Штрихкод распознан')}
      <div class="scan-state">
        <div class="ok-badge">${ICON.check}</div>
        <div class="ss-title">Штрихкод распознан</div>
        <div class="ss-sub"><span class="spin"></span> Ищем продукт…</div>
        <div class="ss-code">${esc2(code)}</div>
      </div>
    </div>`);
  }

  function nutriCell(label, value, has, color) {
    return `<div class="nutri-cell">
      <div class="nc-lab">${label}</div>
      <div class="nc-val${has ? '' : ' nc-missing'}"${has && color ? ` style="color:var(${color})"` : ''}>${has ? Core.fmt(value) : 'нет данных'}</div>
      <div class="nc-unit">${has ? 'на 100 г' : '—'}</div>
    </div>`;
  }

  function showProduct(p, res) {
    res = res || {};
    const comp = Core.completenessLabel(p.complete || 0);
    const compCls = comp.key === 'full' ? 'comp-full' : comp.key === 'partial' ? 'comp-partial' : 'comp-low';
    const canAdd = Core.hasAnyNutrition(p);
    const notes = [];
    if (!canAdd) notes.push('В базе нет данных о питательности этого продукта. Добавить в дневник можно после ввода значений вручную.');
    else if (!p.hasK || !p.hasP || !p.hasF || !p.hasC) notes.push('Не все показатели известны. В дневник попадут только известные значения — отсутствующие не считаются нулём.');
    if (p.suspicious) notes.push('Значения выглядят подозрительно. Проверьте их по упаковке и при необходимости исправьте.');
    if (p.kDerived) notes.push('Калории рассчитаны по белкам, жирам и углеводам.');
    if (res.stale && !res.warn) notes.push('Показаны сохранённые данные. Обновление выполнено в фоне, если есть связь.');
    if (res.warn) notes.push('Нет связи с базой — показаны сохранённые данные.');
    const brandLine = [p.brand, p.manufacturer && p.manufacturer !== p.brand ? p.manufacturer : null].filter(Boolean).join(' · ');
    const sourceLabel = p.mine ? 'Ваш продукт' : (p.edited ? p.source + ' · ваши правки' : p.source);
    const srcUrl = p.sourceUrl && !p.mine ? p.sourceUrl : null;
    paint(`<div class="scan-panel">
      ${topbar('Продукт')}
      <div class="scan-scroll">
        <div class="prod-hero">
          <div class="prod-img">${p.image ? `<img src="${esc2(p.image)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">` : ''}<div class="prod-img-ph">${ICON.food}</div></div>
          <div class="prod-meta">
            <h2 class="prod-name">${esc2(p.name)}</h2>
            ${brandLine ? `<div class="prod-brand">${esc2(brandLine)}</div>` : ''}
            ${p.code ? `<div class="prod-barcode">${ICON.bar}<span>${esc2(p.code)}</span></div>` : ''}
            ${p.serving ? `<div class="prod-serv">Порция: ${esc2(p.serving)}</div>` : ''}
          </div>
        </div>
        <div class="src-row">
          <span class="src-badge">${esc2(sourceLabel)}</span>
          <span class="comp-badge ${compCls}"><i></i>${esc2(comp.text)}</span>
        </div>
        <div class="nutri-grid">
          ${nutriCell('Калории', p.k, p.hasK, '--ac')}
          ${nutriCell('Белки', p.p, p.hasP, '--cp')}
          ${nutriCell('Жиры', p.f, p.hasF, '--cf')}
          ${nutriCell('Углеводы', p.c, p.hasC, '--cc')}
        </div>
        ${notes.length ? `<div class="notes-list">${notes.map(n => `<p class="note-line">${ICON.warn}<span>${esc2(n)}</span></p>`).join('')}</div>` : ''}
        ${canAdd ? `<div class="grams-card">
          <div class="grams-row">
            <button class="step-btn" data-act="stepg" data-v="-10" aria-label="Уменьшить на 10 г">−</button>
            <input id="scanGr" inputmode="decimal" enterkeyhint="done" autocomplete="off" value="100" aria-label="Количество, грамм">
            <span class="grams-unit">${unitOf(p)}</span>
            <button class="step-btn" data-act="stepg" data-v="10" aria-label="Увеличить на 10 г">+</button>
          </div>
          <div class="gpresets">
            ${[10, 25, 50, 100, 250].map(x => `<button data-act="preset" data-v="${x}">${x}</button>`).join('')}
            <button data-act="preset" data-v="focus">Свой</button>
          </div>
          <div id="scanTot" class="total-panel" aria-live="polite"></div>
        </div>` : ''}
        ${p.ingredients ? `<details class="ingr"><summary>Состав</summary><p>${esc2(p.ingredients)}</p></details>` : ''}
        ${srcUrl ? `<p class="src-link">Источник: <a href="${esc2(srcUrl)}" target="_blank" rel="noopener noreferrer">Open Food Facts</a> · данные по лицензии ODbL</p>` : ''}
        <div class="sheet-actions">
          ${canAdd ? `<button class="btn btn-pri" id="scanAdd" data-act="add">Добавить в «${esc2(M[meal])}»</button>` : `<button class="btn btn-pri" data-act="edit">Ввести значения вручную</button>`}
          <div class="row2">
            <button class="btn btn-ghost" data-act="edit">${ICON.edit.replace('<svg', '<svg width="16" height="16"')}Изменить</button>
            <button class="btn btn-ghost" data-act="manual">Другой код</button>
          </div>
        </div>
      </div>
    </div>`);
    recompute();
    const gr = document.getElementById('scanGr');
    if (gr) setTimeout(() => { gr.focus(); gr.select(); }, 120);
  }

  function readGrams() {
    const gr = document.getElementById('scanGr');
    const r = Core.parseNutrientInput(gr ? gr.value : '', 100000);
    return r.value && r.value > 0 ? r.value : 0;
  }
  function recompute() {
    if (!curProd) return;
    const g = readGrams();
    const panel = document.getElementById('scanTot');
    const add = document.getElementById('scanAdd');
    const t = Core.scaleNutrition(curProd, g);
    if (panel) {
      panel.classList.toggle('zero', !g);
      panel.innerHTML = g
        ? `<span class="t-lab">Итого</span><span><span class="t-kcal">${curProd.hasK ? Math.round(t.k) + ' ккал' : '—'}</span><span class="t-mac">Б ${Core.fmt(t.p)} · Ж ${Core.fmt(t.f)} · У ${Core.fmt(t.c)} · ${Core.fmt(g)} ${unitOf(curProd)}</span></span>`
        : `<span class="t-lab">Количество</span><span><span class="t-kcal">не указано</span></span>`;
    }
    if (add) add.disabled = !g;
  }
  function addToDiary() {
    const g = readGrams();
    const p = curProd;
    if (!g || !p || !Core.hasAnyNutrition(p)) return;
    const n = displayName(p), u = unitOf(p);
    const entry = { n, k: +p.k || 0, p: +p.p || 0, f: +p.f || 0, c: +p.c || 0, g, meal, u };
    push([entry]);
    S.recent = [{ n, k: entry.k, p: entry.p, f: entry.f, c: entry.c, u, q: g, mine: p.mine ? 1 : 0 }, ...S.recent.filter(x => x.n != n)].slice(0, 12);
    closeScanner();
    done();
  }

  function showNotFound() {
    paint(`<div class="scan-panel">
      ${topbar('Не найдено')}
      <div class="scan-scroll center">
        <div class="empty">
          <div class="e-icon">${ICON.bar}</div>
          <h3>Штрихкод ${esc2(curCode)} не найден в базе</h3>
          <p>Открытая база Open Food Facts не знает этот штрихкод. Такое бывает с местными брендами. Найдите продукт по названию — например, «молоко 3,2%» или «майонез» — или создайте его вручную.</p>
          <div class="sheet-actions">
            <button class="btn btn-pri" data-act="byname">Найти по названию</button>
            <button class="btn btn-ghost" data-act="create">Создать продукт вручную</button>
            <button class="btn btn-ghost" data-act="rescan">Сканировать ещё</button>
          </div>
        </div>
      </div>
    </div>`);
  }

  /* ———————————— поиск по названию: локальная база (офлайн) + Open Food Facts ———————————— */
  let nameFound = [], nameTimer = 0, nameSeq = 0;
  function localFoods() {
    const base = typeof BASE !== 'undefined' ? BASE : [];
    const mine = typeof S !== 'undefined' && S && S.mine ? S.mine : [];
    return [...mine.map(p => Object.assign({}, p, { mine: true })), ...base];
  }
  function showNameSearch() {
    const canNet = typeof searchOFFsal === 'function';
    paint(`<div class="scan-panel">
      ${topbar('Поиск продукта')}
      <div class="scan-scroll">
        <p class="sheet-sub">Введите название. Подойдут общие продукты (молоко, яйцо, майонез) и ваши продукты — они работают без интернета.</p>
        <label class="field"><span>Название</span>
          <input id="nameInput" class="inp" type="search" autocomplete="off" autocapitalize="sentences" enterkeyhint="search" placeholder="например, молоко 3,2%"></label>
        <div id="nameResults" class="name-results" aria-live="polite"></div>
        ${canNet ? `<div class="sheet-actions"><button class="btn btn-ghost" data-act="netname">Искать в Open Food Facts</button></div>` : ''}
        <div class="sheet-actions"><button class="btn btn-ghost" data-act="backres">К результату сканирования</button></div>
      </div>
    </div>`);
    setTimeout(() => { const i = document.getElementById('nameInput'); if (i) i.focus(); }, 120);
    renderNameLocal();
  }
  function renderNameLocal() {
    const inp = document.getElementById('nameInput');
    const box = document.getElementById('nameResults');
    if (!inp || !box) return;
    const q = inp.value;
    if (!Lookup.normName(q)) { box.innerHTML = ''; nameFound = []; return; }
    // Сначала свои продукты, затем общие (Россия), затем справочник USDA; внутри группы — порядок совпадения
    const SRC_RANK = { mine: 0, common: 1, base: 2 };
    nameFound = Lookup.searchByName(localFoods(), q, 30)
      .map((p, i) => ({ src: p.mine ? 'mine' : (p.common ? 'common' : 'base'), p, i }))
      .sort((a, b) => SRC_RANK[a.src] - SRC_RANK[b.src] || a.i - b.i)
      .map(({ src, p }) => ({ src, p }));
    box.innerHTML = nameRows(nameFound, '');
  }
  function nameRows(list, extraNote) {
    if (!list.length) return `<p class="note">Ничего не найдено в вашей базе и общих продуктах.${extraNote ? ' ' + extraNote : ''}</p>`;
    return list.map((x, i) => {
      const p = x.p;
      const tag = x.src === 'mine' ? 'Ваш продукт' : x.src === 'common' ? 'Общий продукт · ориентировочно' : x.src === 'off' ? 'Open Food Facts' : 'Справочник USDA';
      return `<button class="name-row" data-act="pickname" data-i="${i}">
        <span class="nr-name">${esc2(p.n)}</span>
        <span class="nr-sub">${Math.round(p.k)} ккал · Б ${Core.fmt(p.p)} · Ж ${Core.fmt(p.f)} · У ${Core.fmt(p.c)} на 100 г</span>
        <span class="nr-src">${esc2(tag)}</span></button>`;
    }).join('') + (extraNote ? `<p class="note">${esc2(extraNote)}</p>` : '');
  }
  async function netNameSearch() {
    const inp = document.getElementById('nameInput');
    const box = document.getElementById('nameResults');
    const q = inp ? inp.value.trim() : '';
    if (!Lookup.normName(q) || !box) return;
    const seq = ++nameSeq;
    box.innerHTML = `<div class="scan-status-line"><span class="spin"></span>Ищем в Open Food Facts…</div>`;
    try {
      const r = await searchOFFsal(q, {});
      if (seq !== nameSeq || !isOpen) return;
      const off = (r && r.out ? r.out : []).map(p => ({ src: 'off', p }));
      nameFound = [...nameFound, ...off];
      box.innerHTML = nameRows(nameFound, off.length ? '' : 'В Open Food Facts по этому запросу ничего не нашлось.');
    } catch (e) {
      if (seq !== nameSeq || !isOpen) return;
      box.innerHTML = nameRows(nameFound, 'Нет связи с Open Food Facts. Общие продукты и ваша база доступны и без интернета.');
    }
  }
  /* Выбор из поиска: продукт без штрихкода, поэтому ккал/БЖУ берутся как есть */
  function pickName(i) {
    const x = nameFound[+i];
    if (!x) return;
    const p = x.p;
    const src = x.src === 'mine' ? 'Ваш продукт'
      : x.src === 'common' ? 'Общий продукт · ориентировочно'
      : x.src === 'off' ? 'Open Food Facts (поиск по названию)' : 'Справочник USDA';
    curProd = {
      code: null, name: p.n, nameRu: null, brand: null, manufacturer: null, image: null,
      k: +p.k || 0, p: +p.p || 0, f: +p.f || 0, c: +p.c || 0,
      hasK: true, hasP: true, hasF: true, hasC: true,
      basis: '100g', serving: null, source: src, sourceUrl: null,
      complete: 1, suspicious: false, macroPlausible: true, ingredients: null, categories: null,
      mine: x.src === 'mine', userMod: null
    };
    curResult = { status: 'ok' };
    showProduct(curProd, {});
  }

  function showError(res) {
    const cat = res && res.category;
    const m = ERR[cat] || ERR.unknown;
    let text = m[1];
    if (cat === 'ratelimit' && res.retryAfter) {
      const s = parseFloat(res.retryAfter);
      if (Number.isFinite(s)) text = 'База временно ограничила запросы. Повторите через ' + Math.ceil(s) + ' ' + Core.plural(Math.ceil(s), ['секунду', 'секунды', 'секунд']) + '.';
    }
    const camCats = ['denied', 'nocamera', 'insecure', 'busy', 'lib'];
    const isCam = camCats.includes(cat);
    const retryAct = isCam ? 'rescan' : (curCode ? 'retry' : 'rescan');
    const canRetry = cat !== 'insecure';
    const canCreate = !!curCode && !['denied', 'nocamera', 'insecure', 'lib', 'busy'].includes(cat);
    paint(`<div class="scan-panel">
      ${topbar('Не получилось')}
      <div class="scan-scroll center">
        <div class="empty">
          <div class="e-icon">${ICON.warn}</div>
          <h3>${esc2(m[0])}</h3>
          <p>${esc2(text)}</p>
          <div class="sheet-actions">
            ${canRetry ? `<button class="btn btn-pri" data-act="${retryAct}">Повторить</button>` : ''}
            ${canCreate ? `<button class="btn btn-ghost" data-act="create">Создать продукт вручную</button>` : ''}
            <button class="btn btn-ghost" data-act="manual">Ввести код вручную</button>
          </div>
        </div>
      </div>
    </div>`);
  }

  function showManual(reason) {
    const prefill = curCode || '';
    paint(`<div class="scan-panel">
      ${topbar('Ввод штрихкода')}
      <div class="scan-scroll">
        <p class="sheet-sub">Введите или вставьте код EAN-13, EAN-8, UPC-A или UPC-E: 8, 12, 13 или 14 цифр.</p>
        <label class="field"><span>Штрихкод</span>
          <input id="manualInput" class="inp" inputmode="numeric" autocomplete="off" enterkeyhint="search" value="${esc2(prefill)}" placeholder="например, 4600…"></label>
        <div id="manualErr" class="err-panel" ${reason ? '' : 'hidden'} role="alert">${ICON.warn}<span class="e-txt"><b>Неверный штрихкод</b><span id="manualErrTxt">${esc2(INVALID_TEXT[reason] || INVALID_TEXT.unknown)}</span></span></div>
        <div class="sheet-actions"><button class="btn btn-pri" data-act="find">Найти продукт</button></div>
      </div>
    </div>`);
    setTimeout(() => { const i = document.getElementById('manualInput'); if (i) i.focus(); }, 120);
  }
  function findManual() {
    const inp = document.getElementById('manualInput');
    const raw = inp ? inp.value : '';
    const v = Core.validateBarcode(raw);
    const err = document.getElementById('manualErr');
    if (!v.ok) {
      const t = document.getElementById('manualErrTxt');
      if (t) t.textContent = INVALID_TEXT[v.reason] || INVALID_TEXT.unknown;
      if (err) err.hidden = false;
      if (inp) inp.focus();
      return;
    }
    startLookup(v.code);
  }

  /* ———————————— форма: создание и правка ———————————— */
  const NUT = [['k', 'Калории, ккал', 900], ['p', 'Белки, г', 100], ['f', 'Жиры, г', 100], ['c', 'Углеводы, г', 100]];
  const NERR = { nan: 'Введите число, например 12,5', negative: 'Значение не может быть отрицательным', range: 'Слишком большое значение' };
  function showForm(mode) {
    formMode = mode;
    const base = mode === 'edit' ? curProd : null;
    const val = x => (x == null ? '' : String(Math.round(x * 100) / 100).replace('.', ','));
    paint(`<div class="scan-panel">
      ${topbar(mode === 'edit' ? 'Изменить продукт' : 'Новый продукт')}
      <div class="scan-scroll">
        <label class="field"><span>Название</span>
          <input id="fName" class="inp" autocomplete="off" enterkeyhint="next" placeholder="Например, Творог 5%" value="${esc2(base ? base.name : '')}"></label>
        <label class="field"><span>Бренд или производитель</span>
          <input id="fBrand" class="inp" autocomplete="off" enterkeyhint="next" placeholder="необязательно" value="${esc2(base && base.brand || '')}"></label>
        <label class="field"><span>Штрихкод</span>
          <input id="fCode" class="inp" inputmode="numeric" autocomplete="off" placeholder="необязательно" value="${esc2(base ? base.code || '' : curCode || '')}"></label>
        <p class="sheet-sub" style="margin:18px 0 0">Значения на 100 г. Пустое поле — «нет данных», не ноль.</p>
        <div class="form-grid">
          ${NUT.map(([k, lab]) => `<label class="field"><span>${lab}</span>
            <input id="f_${k}" class="inp" inputmode="decimal" autocomplete="off" placeholder="—" value="${val(base ? base[k] : null)}" data-nut="${k}"></label>`).join('')}
        </div>
        <div id="fErr" class="err-panel" hidden role="alert">${ICON.warn}<span class="e-txt"><b>Проверьте данные</b><span id="fErrTxt"></span></span></div>
        <p class="note">${mode === 'edit' ? (base && base.mine ? 'Изменения сохранятся в вашей базе продуктов.' : 'Ваши правки сохранятся отдельно: при обновлении данных из базы они не перезаписываются.') : 'Если калории не указаны, но есть БЖУ, они рассчитаются по формуле 4·Б + 9·Ж + 4·У.'}</p>
        <div class="sheet-actions">
          <button class="btn btn-pri" data-act="saveForm">${mode === 'edit' ? 'Сохранить изменения' : 'Сохранить продукт'}</button>
          <button class="btn btn-ghost" data-act="formCancel">Отмена</button>
        </div>
      </div>
    </div>`);
    setTimeout(() => { const n = document.getElementById('fName'); if (n) n.focus(); }, 120);
  }
  function formError(msg) {
    const e = document.getElementById('fErr'), t = document.getElementById('fErrTxt');
    if (t) t.textContent = msg; if (e) e.hidden = false;
  }
  function saveForm() {
    const name = (document.getElementById('fName').value || '').trim();
    const brand = (document.getElementById('fBrand').value || '').trim() || null;
    const codeRaw = (document.getElementById('fCode').value || '').trim();
    if (!name) return formError('Введите название продукта.');
    if (name.length > 120) return formError('Название слишком длинное.');
    let code = null;
    if (codeRaw) {
      const v = Core.validateBarcode(codeRaw);
      if (!v.ok) return formError(INVALID_TEXT[v.reason] || INVALID_TEXT.unknown);
      code = v.code;
    }
    const vals = {}; let bad = null;
    for (const [k, lab, max] of NUT) {
      const el = document.getElementById('f_' + k);
      const r = Core.parseNutrientInput(el.value, max);
      if (r.error) { bad = lab + ': ' + NERR[r.error]; break; }
      vals[k] = r.value;   // null = нет данных
    }
    if (bad) return formError(bad);
    if (vals.p != null && vals.f != null && vals.c != null && vals.p + vals.f + vals.c > 100.0001)
      return formError('Белки, жиры и углеводы вместе не могут превышать 100 г на 100 г.');
    const kDerived = vals.k == null && (vals.p != null || vals.f != null || vals.c != null);
    if (kDerived) vals.k = Math.round(4 * (vals.p || 0) + 9 * (vals.f || 0) + 4 * (vals.c || 0));
    if (vals.k != null && vals.k > 900) return formError('Калории не могут быть больше 900 на 100 г.');

    if (formMode === 'edit' && curProd) return saveEdit({ name, brand, code, vals, kDerived });
    return saveNew({ name, brand, code, vals, kDerived });
  }
  function saveNew(d) {
    const now = Date.now();
    const v = d.vals;
    const rec = {
      code: d.code || null, name: d.name, nameRu: null, brand: d.brand, manufacturer: null, image: null,
      k: v.k, p: v.p, f: v.f, c: v.c,
      hasK: v.k != null, hasP: v.p != null, hasF: v.f != null, hasC: v.c != null,
      basis: '100g', serving: null, source: 'Ручной ввод', sourceUrl: null,
      complete: Core.completeness({ hasK: v.k != null, hasP: v.p != null, hasF: v.f != null, hasC: v.c != null, k: v.k, macroPlausible: true }),
      suspicious: false, macroPlausible: (v.p || 0) + (v.f || 0) + (v.c || 0) <= 105, ingredients: null, categories: null,
      mine: true, userMod: null, kDerived: d.kDerived, negative: false, retrievedAt: now, updatedAt: now, createdAt: now
    };
    // Личная база (обычный поиск по названию): ключи, которые понимает app.js
    const entry = { n: d.brand && !d.name.includes(d.brand) ? d.name + ', ' + d.brand : d.name,
      k: v.k || 0, p: v.p || 0, f: v.f || 0, c: v.c || 0, mine: 1, code: d.code || undefined };
    S.mine = [entry, ...S.mine.filter(x => !(d.code && x.code === d.code) && x.n != entry.n)];
    save();
    const finish = () => { curCode = rec.code; curProd = view(rec); curResult = { status: 'ok' }; showProduct(curProd, {}); };
    if (rec.code) cachePut(rec).then(finish); else finish();
  }
  function saveEdit(d) {
    const base = curProd;
    const v = d.vals;
    if (!base.code && !base.mine) return saveNew(d);   // продукт из справочника без штрихкода → личная копия
    if (base.mine) {
      // Свой продукт: правим запись напрямую и обновляем личную базу поиска
      const now = Date.now();
      const rec = Object.assign({}, base, {
        name: d.name, brand: d.brand, k: v.k, p: v.p, f: v.f, c: v.c,
        hasK: v.k != null, hasP: v.p != null, hasF: v.f != null, hasC: v.c != null,
        kDerived: d.kDerived, userMod: null, updatedAt: now, retrievedAt: now
      });
      rec.complete = Core.completeness({ hasK: rec.hasK, hasP: rec.hasP, hasF: rec.hasF, hasC: rec.hasC, k: rec.k, macroPlausible: rec.macroPlausible });
      delete rec.edited;
      S.mine = S.mine.map(x => (x.code && x.code === base.code ? { n: displayName(rec), k: v.k || 0, p: v.p || 0, f: v.f || 0, c: v.c || 0, mine: 1, code: x.code } : x));
      save();
      cachePut(rec).then(() => { curProd = view(rec); showProduct(curProd, {}); });
      return;
    }
    // Чужой (из базы) продукт: правка хранится отдельно и переживает обновления
    const userMod = { name: d.name, brand: d.brand, k: v.k, p: v.p, f: v.f, c: v.c };
    cacheGet(base.code).then(rec => {
      const src = rec || base;
      const next = Object.assign({}, src, { userMod, updatedAt: Date.now() });
      return cachePut(next).then(() => { curProd = view(next); showProduct(curProd, {}); });
    });
  }

  /* ———————————— действия и клавиатура ———————————— */
  function onClick(e) {
    const b = e.target.closest('[data-act]');
    if (!b || !isOpen) return;
    switch (b.dataset.act) {
      case 'close': closeScanner(); break;
      case 'torch': toggleTorch(); break;
      case 'manual': leaveCamera(); showManual(); break;
      case 'find': findManual(); break;
      case 'add': addToDiary(); break;
      case 'edit': if (curProd) showForm('edit'); break;
      case 'create': showForm('create'); break;
      case 'byname': showNameSearch(); break;
      case 'backres': if (curProd) showProduct(curProd, curResult || {}); else showNotFound(); break;
      case 'netname': netNameSearch(); break;
      case 'pickname': pickName(b.dataset.i); break;
      case 'saveForm': saveForm(); break;
      case 'formCancel':
        if (curProd) showProduct(curProd, curResult || {});
        else showNotFound();
        break;
      case 'rescan': startCamera(); break;
      case 'retry': if (curCode) startLookup(curCode); break;
      case 'preset': {
        const gr = document.getElementById('scanGr');
        if (!gr) break;
        if (b.dataset.v === 'focus') { gr.focus(); gr.select(); }
        else { gr.value = b.dataset.v; recompute(); }
        break;
      }
      case 'stepg': {
        const gr = document.getElementById('scanGr');
        if (!gr) break;
        const next = Math.max(0, Math.round((readGrams() + Number(b.dataset.v)) * 100) / 100);
        gr.value = String(next).replace('.', ',');
        recompute();
        break;
      }
    }
  }
  function onInput(e) {
    const id = e.target && e.target.id;
    if (id === 'scanGr') recompute();
    else if (id === 'manualInput') { const err = document.getElementById('manualErr'); if (err) err.hidden = true; }
    else if (id === 'nameInput') { clearTimeout(nameTimer); nameTimer = setTimeout(renderNameLocal, 120); }
  }
  function onKey(e) {
    if (!isOpen) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeScanner(); return; }
    if (e.key === 'Enter') {
      if (e.target.id === 'scanGr') { e.preventDefault(); addToDiary(); }
      else if (e.target.id === 'manualInput') { e.preventDefault(); findManual(); }
      else if (e.target.id === 'nameInput') { e.preventDefault(); netNameSearch(); }
    }
  }

  /* ———————————— мост и жизненный цикл ———————————— */
  window.openBarcodeScanner = openBarcodeScanner;
  // Камера не должна оставаться включённой в фоне
  document.addEventListener('visibilitychange', () => { if (document.hidden && isOpen) closeScanner(); });
  window.addEventListener('pagehide', () => { if (isOpen) closeScanner(); });
  // Escape закрывает сканер, не затрагивая нижний лист под ним
  document.addEventListener('keydown', e => {
    if (isOpen && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeScanner(); }
  }, true);
})();
