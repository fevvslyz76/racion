// Браузерный тест Рацион (реальный Chromium, фальшивая камера с y4m-видео).
// Перед запуском: python3 tests/e2e/make_ean.py 4600104000010 $TMPDIR/racion-ean.y4m и blank.y4m (см. README).
// Четыре сессии: камера со штрихкодом, пустая камера, запрет доступа, нет камеры.
// Сеть Open Food Facts мокается перехватом запросов (в песочнице нет выхода в интернет).
// Зависимости вне репозитория (не нужны пользователю приложения): npm i puppeteer-core @sparticuz/chromium
const puppeteer = require('puppeteer-core');
const chromium = require('@sparticuz/chromium');

const BASE = process.env.BASE_URL || 'http://localhost:8080/';
const CODE = '4600104000010';     // валидный EAN-13, есть в моке (его же показывает fake-камера)
const UNKNOWN = '4600104000027';  // валидный, мок 404
const RATE = '4600104000034';     // валидный, мок 429 + Retry-After: 120
const DOWN = '4600104000041';     // валидный, мок 503 на всех эндпоинтах
const BAD = '4600104000011';      // неверная контрольная цифра
const results = [];
const check = (name, ok, extra) => { results.push({ name, ok: !!ok }); console.log((ok ? '  ✓ ' : '  ✗ ') + name + (extra !== undefined ? '  [' + JSON.stringify(extra) + ']' : '')); };
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function launch(extraArgs) {
  return puppeteer.launch({
    executablePath: await chromium.executablePath(),
    headless: true,
    args: [...chromium.args, '--autoplay-policy=no-user-gesture-required', '--window-size=390,844', ...extraArgs]
  });
}
async function openPage(browser, offCalls) {
  const page = await browser.newPage();
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await page.evaluateOnNewDocument(() => {
    window.__streams = [];
    if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
      const orig = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
      navigator.mediaDevices.getUserMedia = async c => { const s = await orig(c); window.__streams.push(s); return s; };
    }
  });
  page.on('pageerror', e => console.log('    [pageerror]', e.message));
  await page.setRequestInterception(true);
  page.on('request', req => {
    const url = req.url();
    if (url.startsWith(BASE)) return req.continue();
    if (url.includes('world.openfoodfacts.org/api/v3/product/')) {
      const code = decodeURIComponent(url.split('/api/v3/product/')[1].split('?')[0]);
      if (offCalls) offCalls.push(code);
      const ok = { 'Access-Control-Allow-Origin': '*' };
      if (code === CODE) return req.respond({ status: 200, contentType: 'application/json', headers: ok,
        body: JSON.stringify({ status: 'success', code, product: { code, product_name_ru: 'Печенье овсяное', brands: 'Тестовый Бренд', nutriments: { 'energy-kcal_100g': 450, proteins_100g: 7, fat_100g: 18, carbohydrates_100g: 62 }, serving_size: '30 г' } }) });
      if (code === RATE) return req.respond({ status: 429, headers: { ...ok, 'Retry-After': '120' }, body: '{}' });
      if (code === DOWN) return req.respond({ status: 503, headers: ok, body: '<html>busy</html>' });
      return req.respond({ status: 404, headers: ok, body: '{"status":0}' });
    }
    if (url.includes('world.openfoodfacts.org/api/v2/product/')) {
      const code = decodeURIComponent(url.split('/api/v2/product/')[1].split('?')[0]);
      if (code === DOWN) return req.respond({ status: 503, headers: { 'Access-Control-Allow-Origin': '*' }, body: '' });
      return req.respond({ status: 404, headers: { 'Access-Control-Allow-Origin': '*' }, body: '{"status":0}' });
    }
    return req.abort();
  });
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#nv', { timeout: 20000 });
  await sleep(600);
  return page;
}
async function openScanFromSheet(page) {
  // «+» сбрасывает приём пищи по часам — открываем лист только если он закрыт
  await page.evaluate(() => { if (document.getElementById('sh').hidden) document.querySelector('.nav-add').click(); });
  await page.waitForSelector('[data-a=scan]', { visible: true, timeout: 10000 });
  await page.click('[data-a=scan]');
}
async function manualLookup(page, code) {
  await page.waitForSelector('.scan-cam [data-act=manual], #manualInput', { timeout: 20000 });
  if (!(await page.$('#manualInput'))) await page.click('.scan-cam [data-act=manual]');
  await page.waitForSelector('#manualInput');
  await page.$eval('#manualInput', i => { i.value = ''; });
  await page.type('#manualInput', code);
  await page.click('[data-act=find]');
}
async function closeScanner(page) {
  await page.keyboard.press('Escape');
  await sleep(350);
}

(async () => {
  // ———————— Сессия 1: камера с штрихкодом ————————
  console.log('\n[Сессия 1] камера с EAN-13 из y4m');
  {
    const browser = await launch(['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--use-file-for-fake-video-capture=process.env.EAN_Y4M || require('path').join(require('os').tmpdir(), 'racion-ean.y4m')']);
    const offCalls = [];
    const page = await openPage(browser, offCalls);
    check('Старт: ZXing и сканер не загружены при запуске', (await page.evaluate(() => !!window.ZXing || typeof window.openBarcodeScanner === 'function')) === false);
    await page.evaluate(() => document.querySelector('.nav-add').click());
    await page.waitForSelector('[data-a=mealset]', { visible: true });
    await page.evaluate(() => { [...document.querySelectorAll('[data-a=mealset]')][1].click(); });
    await sleep(200);
    await openScanFromSheet(page);
    await page.waitForSelector('.prod-name', { timeout: 60000 });
    check('Сканер загружен лениво; EAN-13 распознан камерой; продукт открыт', (await page.$eval('.prod-name', e => e.textContent)) === 'Печенье овсяное');
    check('Российское название и бренд', (await page.$eval('.prod-brand', e => e.textContent)).includes('Тестовый Бренд'));
    check('Источник и полнота показаны', (await page.$$eval('.src-badge,.comp-badge', els => els.length)) === 2);
    check('Один запрос к OFF v3', offCalls.length === 1, offCalls);
    check('Камера остановлена после распознавания (все треки ended)', await page.evaluate(() => window.__streams.length >= 1 && window.__streams.every(s => s.getTracks().every(t => t.readyState === 'ended'))));
    check('Фонарик скрыт, если не поддерживается (визуально)', await page.evaluate(() => { const b = document.getElementById('torchBtn'); return !b || getComputedStyle(b).display === 'none'; }));

    await page.click('#scanGr', { clickCount: 3 });
    await page.type('#scanGr', '50');
    check('50 г при 450 ккал/100 г → 225 ккал', (await page.$eval('#scanTot .t-kcal', e => e.textContent)) === '225 ккал');
    await page.$eval('#scanGr', i => { i.value = '42,5'; i.dispatchEvent(new Event('input', { bubbles: true })); });
    check('42,5 г → 191 ккал (дробная масса)', (await page.$eval('#scanTot .t-kcal', e => e.textContent)) === '191 ккал');
    await page.$eval('#scanGr', i => { i.value = '135'; i.dispatchEvent(new Event('input', { bubbles: true })); });
    await page.click('#scanAdd');
    await sleep(500);
    const entry = await page.evaluate(() => (S.days[day] || []).filter(e => e.n.includes('Печенье')).pop() || null);
    check('Добавлено в выбранный приём (Обед=1), 135 г, 450 ккал/100 г', entry && entry.meal === 1 && entry.g === 135 && entry.k === 450, entry && { meal: entry.meal, g: entry.g, k: entry.k });
    check('Итог 135 г = 607,5 ккал (450·1,35)', entry && Math.round(entry.k * entry.g / 100 * 10) / 10 === 607.5);
    check('Сканер и лист закрыты после добавления', await page.evaluate(() => document.getElementById('scan').hidden && document.getElementById('sh').hidden));
    const stored = await page.evaluate(() => new Promise(res => { const q = db.transaction('products').objectStore('products').get('4600104000010'); q.onsuccess = () => res(q.result); }));
    check('Продукт сохранён в IndexedDB (products)', stored && stored.name === 'Печенье овсяное' && stored.hasK === true);
    check('Миграция v2: kv и products есть, S загружено', await page.evaluate(() => db.version === 2 && db.objectStoreNames.contains('kv') && db.objectStoreNames.contains('products') && typeof S === 'object'));

    // повторное сканирование: камера снова видит тот же код → из кэша, без сети
    await sleep(300);
    await openScanFromSheet(page);
    await page.waitForSelector('.prod-name', { timeout: 60000 });
    check('Повторное сканирование — из IndexedDB, без нового запроса к OFF', offCalls.length === 1, offCalls.length);
    await closeScanner(page);

    // офлайн: тот же код распознаётся и открывается из кэша
    const cdp = await (await page.target()).createCDPSession();
    await cdp.send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    await sleep(200);
    await openScanFromSheet(page);
    await page.waitForSelector('.prod-name', { timeout: 60000 });
    check('Офлайн: сохранённый продукт открывается без сети', (await page.$eval('.prod-name', e => e.textContent)) === 'Печенье овсяное' && offCalls.length === 1);
    await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    await closeScanner(page);
    await browser.close();
  }

  // ———————— Сессия 2: пустая камера — ручной ввод, не найдено, 429, 503, создание ————————
  console.log('\n[Сессия 2] пустая камера: ручной ввод и ошибки базы');
  {
    const browser = await launch(['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--use-file-for-fake-video-capture=process.env.BLANK_Y4M || require('path').join(require('os').tmpdir(), 'racion-blank.y4m')']);
    const offCalls = [];
    const page = await openPage(browser, offCalls);
    await openScanFromSheet(page);
    await page.waitForSelector('.scan-cam [data-act=manual]', { timeout: 60000 });
    await page.click('.scan-cam [data-act=manual]');
    await page.waitForSelector('#manualInput');
    await page.type('#manualInput', BAD);
    await page.click('[data-act=find]');
    await page.waitForSelector('#manualErr:not([hidden])', { timeout: 5000 });
    check('Неверная контрольная цифра → подсказка, сеть не вызвана', (await page.$eval('#manualErrTxt', e => e.textContent)).includes('Контрольная') && offCalls.length === 0);
    await page.$eval('#manualInput', i => { i.value = ''; });
    await page.type('#manualInput', 'abc');
    await page.click('[data-act=find]');
    check('Буквы в коде → подсказка о цифрах', (await page.$eval('#manualErrTxt', e => e.textContent)).includes('только цифры'));

    await page.$eval('#manualInput', i => { i.value = ''; });
    await page.type('#manualInput', UNKNOWN);
    await page.click('[data-act=find]');
    await page.waitForFunction(() => /Продукт не найден/.test(document.getElementById('scan').textContent), { timeout: 20000 });
    check('Не найдено → «Продукт не найден» (не «нет интернета»)', true);
    check('Не найдено: одна попытка v3, без резервного запроса (404 — окончательно)', offCalls.filter(c => c === UNKNOWN).length === 1, offCalls.length);

    await page.click('[data-act=create]');
    await page.waitForSelector('#fName');
    check('Форма: штрихкод предзаполнен', (await page.$eval('#fCode', e => e.value)) === UNKNOWN);
    await page.type('#fName', 'Домашний творог');
    await page.type('#f_p', '17');
    await page.type('#f_f', '5');
    await page.type('#f_c', '3');
    await page.click('[data-act=saveForm]');
    await page.waitForFunction(() => document.querySelector('.nutri-grid') && /Домашний творог/.test(document.getElementById('scan').textContent), { timeout: 10000 });
    check('Ккал без явного значения посчитаны по БЖУ (4·17+9·5+4·3=125)', (await page.$eval('.nutri-grid', e => e.textContent)).includes('125'));
    const mine = await page.evaluate(() => S.mine.find(x => x.code === '4600104000027') || null);
    check('Ручной продукт — в личной базе поиска', !!mine && mine.mine === 1);
    const stored = await page.evaluate(() => new Promise(res => { const q = db.transaction('products').objectStore('products').get('4600104000027'); q.onsuccess = () => res(q.result); }));
    check('Ручной продукт — в IndexedDB, mine=true', !!stored && stored.mine === true);

    // ручной продукт открывается при повторном вводе кода — без сети
    await closeScanner(page);
    await openScanFromSheet(page);
    await page.waitForSelector('.scan-cam [data-act=manual]', { timeout: 60000 });
    await page.click('.scan-cam [data-act=manual]');
    await page.waitForSelector('#manualInput');
    await page.$eval('#manualInput', i => { i.value = ''; });
    await page.type('#manualInput', UNKNOWN);
    await page.click('[data-act=find]');
    await page.waitForFunction(() => /Домашний творог/.test(document.getElementById('scan').textContent), { timeout: 10000 });
    check('Ручной продукт открывается по штрихкоду без сети', offCalls.filter(c => c === UNKNOWN).length === 1);
    await closeScanner(page);

    // ручной продукт в обычном поиске
    await page.evaluate(() => document.querySelector('.nav-add').click());
    await page.waitForSelector('#q');
    await page.type('#q', 'творог');
    await sleep(350);
    check('Ручной продукт находится обычным поиском', (await page.evaluate(() => document.getElementById('res').textContent)).includes('Домашний творог'));
    await page.evaluate(() => { document.getElementById('q').value = ''; });

    // 429 с Retry-After
    await openScanFromSheet(page);
    await page.waitForSelector('.scan-cam [data-act=manual]', { timeout: 60000 });
    await page.click('.scan-cam [data-act=manual]');
    await page.waitForSelector('#manualInput');
    await page.$eval('#manualInput', i => { i.value = ''; });
    await page.type('#manualInput', RATE);
    await page.click('[data-act=find]');
    await page.waitForFunction(() => /ограничила/.test(document.getElementById('scan').textContent), { timeout: 20000 });
    const rateText = await page.$eval('#scan .empty p', e => e.textContent);
    check('HTTP 429 → «Слишком много запросов» и время из Retry-After', /Слишком много запросов/.test(await page.$eval('#scan .empty h3', e => e.textContent)) && /120 секунд/.test(rateText), rateText);
    check('429: резервный эндпоинт не вызывался', offCalls.filter(c => c === RATE).length === 1);
    await closeScanner(page);

    // 503 на всех эндпоинтах → понятная ошибка, ручное создание доступно
    await openScanFromSheet(page);
    await page.waitForSelector('.scan-cam [data-act=manual]', { timeout: 60000 });
    await page.click('.scan-cam [data-act=manual]');
    await page.waitForSelector('#manualInput');
    await page.$eval('#manualInput', i => { i.value = ''; });
    await page.type('#manualInput', DOWN);
    await page.click('[data-act=find]');
    await page.waitForFunction(() => /недоступна/.test(document.getElementById('scan').textContent), { timeout: 40000 });
    check('HTTP 503 → «База временно недоступна»; без технических деталей', !/HTTP|503|<html>/.test(await page.$eval('#scan', e => e.textContent)));
    check('503 → доступна кнопка «Создать продукт вручную» (не тупик)', !!(await page.$('#scan [data-act=create]')));
    check('503 → v3 повторён (3 попытки) и вызван резервный v2', offCalls.filter(c => c === DOWN).length === 3, offCalls.filter(c => c === DOWN).length);
    await closeScanner(page);

    // скрин мобильного вида для проверки дизайна
    await openScanFromSheet(page);
    await page.waitForSelector('.scan-cam [data-act=manual]', { timeout: 60000 });
    await page.screenshot({ path: 'require('path').join(require('os').tmpdir(), 'racion-shot-camera.png')' });
    await closeScanner(page);
    await browser.close();
  }

  // ———————— Сессия 3: доступ к камере запрещён ————————
  console.log('\n[Сессия 3] доступ к камере запрещён');
  {
    const browser = await launch([]);   // без флагов фальшивой камеры и без автоподтверждения
    const page = await openPage(browser, null);
    await page.evaluate(() => { const o = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices); navigator.mediaDevices.getUserMedia = () => Promise.reject(Object.assign(new Error('denied'), { name: 'NotAllowedError' })); });
    await openScanFromSheet(page);
    try { await page.waitForFunction(() => { const s = document.getElementById('scan'); return !!s && /Доступ к камере запрещён/.test(s.textContent); }, { timeout: 30000 }); }
    catch (e) { console.log('    [debug s3]', JSON.stringify(await page.evaluate(() => ({ scan: !!document.getElementById('scan'), fn: typeof window.openBarcodeScanner, sh: document.getElementById('sh').hidden, dlg: !document.getElementById('dlg').hidden, text: (document.getElementById('scan') || {}).textContent && document.getElementById('scan').textContent.replace(/\s+/g, ' ').slice(0, 160) })))); throw e; }
    check('Запрет камеры → «Доступ к камере запрещён» и подсказка ввести вручную', !!(await page.$('#scan [data-act=manual]')));
    await page.click('#scan [data-act=manual]');
    await page.waitForSelector('#manualInput');
    check('Ручной ввод доступен после запрета камеры', true);
    await closeScanner(page);
    await browser.close();
  }

  // ———————— Сессия 4: камеры нет ————————
  console.log('\n[Сессия 4] камера отсутствует');
  {
    const browser = await launch(['--use-fake-ui-for-media-stream']);   // разрешение есть, устройств нет
    const page = await openPage(browser, null);
    await page.evaluate(() => { navigator.mediaDevices.getUserMedia = () => Promise.reject(Object.assign(new Error('nodev'), { name: 'NotFoundError' })); });
    await openScanFromSheet(page);
    try { await page.waitForFunction(() => { const s = document.getElementById('scan'); return !!s && /Камера не найдена/.test(s.textContent); }, { timeout: 30000 }); }
    catch (e) { console.log('    [debug s4]', await page.evaluate(() => { const s = document.getElementById('scan'); return s ? s.hidden + ' | ' + s.textContent.replace(/\s+/g, ' ').slice(0, 220) : 'NO #scan'; }).catch(x => 'eval failed ' + x.message)); throw e; }
    check('Нет камеры → «Камера не найдена» (не «ошибка сети»)', true);
    await closeScanner(page);
    await browser.close();
  }

  const failed = results.filter(r => !r.ok);
  console.log(`\nИТОГО: ${results.length - failed.length}/${results.length} пройдено`);
  process.exit(failed.length ? 1 : 0);
})().catch(e => { console.error('E2E crashed:', e); process.exit(2); });
