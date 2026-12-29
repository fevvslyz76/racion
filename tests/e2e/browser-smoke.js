// Браузерный тест Рацион (реальный Chromium, фальшивая камера с y4m-видео).
// Сеть Open Food Facts мокается перехватом запросов: в песочнице нет выхода в интернет,
// поэтому ответы OFF — это ФОРМА ответа по документации, а не живые данные.
//
// Подготовка (см. README):
//   python3 tests/e2e/make_ean.py 4600104000010 $TMP/ean.y4m      (EAN-13)
//   python3 tests/e2e/make_ean.py 96385074 $TMP/ean8.y4m          (EAN-8)
//   python3 tests/e2e/make_ean.py 036000291452 $TMP/upca.y4m      (UPC-A)
//   python3 tests/e2e/make_ean.py blank $TMP/blank.y4m
//   python3 -m http.server 8080   (в корне репозитория)
//   NODE_PATH=<папка с puppeteer-core и @sparticuz/chromium> node tests/e2e/browser-smoke.js
const path = require('path');
const os = require('os');
const puppeteer = require('puppeteer-core');
const chromium = require('@sparticuz/chromium');

const TMP = os.tmpdir();
const FIX = {
  ean: process.env.EAN_Y4M || path.join(TMP, 'racion-ean.y4m'),
  ean8: process.env.EAN8_Y4M || path.join(TMP, 'racion-ean8.y4m'),
  upca: process.env.UPCA_Y4M || path.join(TMP, 'racion-upca.y4m'),
  blank: process.env.BLANK_Y4M || path.join(TMP, 'racion-blank.y4m')
};
const BASE = process.env.BASE_URL || 'http://localhost:8080/';

// Тестовые коды (валидные по контрольной сумме; товары в реальной базе не проверялись)
const CODE = '4600104000010';   // EAN-13, найден в моке
const UNKNOWN = '4600104000027';// EAN-13, нет в моке (404 на v3 и v2)
const RATE = '4600104000034';   // мок 429 + Retry-After: 120
const DOWN = '4600104000041';   // мок 503 на всех эндпоинтах
const BAD = '4600104000011';    // неверная контрольная цифра
const EAN8 = '96385074';        // EAN-8, найден в моке
const UPCA12 = '036000291452';  // UPC-A (12 знаков); в моке лежит только в 12-значной форме

// Ответы мока (форма по документации OFF; значения условные)
const FOUND = {
  [CODE]: { name: 'Печенье овсяное', brand: 'Тестовый Бренд', kcal: 450, p: 7, f: 18, c: 62, serving: '30 г' },
  [EAN8]: { name: 'Тестовый EAN-8 продукт', brand: 'Тест', kcal: 200, p: 5, f: 5, c: 30 },
  [UPCA12]: { name: 'Тестовый UPC-A продукт', brand: 'Тест', kcal: 100, p: 1, f: 1, c: 20 }
};

const results = [];
const check = (name, ok, extra) => { results.push({ name, ok: !!ok }); console.log((ok ? '  ✓ ' : '  ✗ ') + name + (extra !== undefined ? '  [' + JSON.stringify(extra) + ']' : '')); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const CORS = { 'Access-Control-Allow-Origin': '*' };

async function launch(extraArgs) {
  return puppeteer.launch({
    executablePath: await chromium.executablePath(),
    headless: true,
    args: [...chromium.args, '--autoplay-policy=no-user-gesture-required', '--window-size=390,844', ...extraArgs]
  });
}
function fakeCam(file) {
  return ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--use-file-for-fake-video-capture=' + file];
}

// calls: массив строк 'v3:<код>' / 'v2:<код>' — для проверки последовательности запросов
async function openPage(browser, calls, opts) {
  opts = opts || {};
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
    const m3 = url.match(/world\.openfoodfacts\.org\/api\/v3\/product\/([^?]+)/);
    const m2 = url.match(/world\.openfoodfacts\.org\/api\/v2\/product\/([^?]+)/);
    if (m3 || m2) {
      const v = m3 ? 'v3' : 'v2';
      const code = decodeURIComponent((m3 || m2)[1]);
      if (calls) calls.push(v + ':' + code);
      if (code === DOWN) return req.respond({ status: 503, headers: CORS, body: '<html>busy</html>' });
      if (code === RATE && v === 'v3') return req.respond({ status: 429, headers: { ...CORS, 'Retry-After': '120' }, body: '{}' });
      const f = FOUND[code];
      if (f) {
        const product = { code, product_name_ru: f.name, brands: f.brand, nutriments: { 'energy-kcal_100g': f.kcal, proteins_100g: f.p, fat_100g: f.f, carbohydrates_100g: f.c } };
        if (f.serving) product.serving_size = f.serving;
        const body = v === 'v3' ? { status: 'success', product } : { status: 1, product };
        return req.respond({ status: 200, contentType: 'application/json', headers: CORS, body: JSON.stringify(body) });
      }
      return req.respond({ status: 404, headers: CORS, body: '{"status":0}' });
    }
    if (opts.blockSearch && /search\.openfoodfacts\.org/.test(url)) return req.respond({ status: 200, contentType: 'application/json', headers: CORS, body: '{"hits":[]}' });
    return req.abort();
  });
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#nv', { timeout: 20000 });
  await sleep(600);
  return page;
}
async function openScanFromSheet(page) {
  await page.evaluate(() => { if (document.getElementById('sh').hidden) document.querySelector('.nav-add').click(); });
  await page.waitForSelector('[data-a=scan]', { visible: true, timeout: 10000 });
  await page.click('[data-a=scan]');
}
async function openManual(page) {
  await page.waitForSelector('.scan-cam [data-act=manual]', { timeout: 60000 });
  await page.click('.scan-cam [data-act=manual]');
  await page.waitForSelector('#manualInput');
}
async function typeManual(page, code) {
  await page.$eval('#manualInput', i => { i.value = ''; });
  await page.type('#manualInput', code);
  await page.click('[data-act=find]');
}
async function closeScanner(page) {
  await page.keyboard.press('Escape');
  await sleep(350);
}
async function setOnline(cdp, offline) {
  await cdp.send('Network.emulateNetworkConditions', { offline, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
}
async function diaryLast(page, re) {
  return page.evaluate(src => { const rx = new RegExp(src); return (S.days[day] || []).filter(e => rx.test(e.n)).pop() || null; }, re.source);
}

(async () => {
  // ———————— Сессия 1: EAN-13 с камеры ————————
  console.log('\n[Сессия 1] EAN-13 с камеры');
  {
    const browser = await launch(fakeCam(FIX.ean));
    const calls = [];
    const page = await openPage(browser, calls);
    check('Старт: ZXing и сканер не загружены при запуске', (await page.evaluate(() => !!window.ZXing || typeof window.openBarcodeScanner === 'function')) === false);
    await openScanFromSheet(page);
    await page.waitForSelector('.prod-name', { timeout: 60000 });
    check('EAN-13 распознан камерой; продукт открыт', (await page.$eval('.prod-name', e => e.textContent)) === 'Печенье овсяное');
    check('Российское название и бренд', (await page.$eval('.prod-brand', e => e.textContent)).includes('Тестовый Бренд'));
    check('Один запрос к OFF v3 (без лишних)', calls.length === 1, calls);
    check('Камера остановлена после распознавания', await page.evaluate(() => window.__streams.length >= 1 && window.__streams.every(s => s.getTracks().every(t => t.readyState === 'ended'))));
    await page.click('#scanGr', { clickCount: 3 });
    await page.type('#scanGr', '50');
    check('50 г при 450 ккал/100 г → 225 ккал', (await page.$eval('#scanTot .t-kcal', e => e.textContent)) === '225 ккал');
    await page.click('#scanAdd');
    await sleep(500);
    const e1 = await diaryLast(page, /Печенье/);
    check('Запись добавлена в дневник: 50 г → 225 ккал', e1 && e1.g === 50 && Math.round(e1.k * e1.g / 100) === 225, e1 && { g: e1.g, k: e1.k });
    await browser.close();
  }

  // ———————— Сессия 2: EAN-8 с камеры ————————
  console.log('\n[Сессия 2] EAN-8 с камеры');
  {
    const browser = await launch(fakeCam(FIX.ean8));
    const calls = [];
    const page = await openPage(browser, calls);
    await openScanFromSheet(page);
    await page.waitForSelector('.prod-name', { timeout: 60000 });
    check('EAN-8 распознан камерой и найден', (await page.$eval('.prod-name', e => e.textContent)) === 'Тестовый EAN-8 продукт');
    check('EAN-8: запрос ушёл с 8-значным кодом', calls[0] === 'v3:' + EAN8, calls);
    await browser.close();
  }

  // ———————— Сессия 3: UPC-A с камеры (код в базе — только 12-значный) ————————
  console.log('\n[Сессия 3] UPC-A с камеры');
  {
    const browser = await launch(fakeCam(FIX.upca));
    const calls = [];
    const page = await openPage(browser, calls);
    await openScanFromSheet(page);
    await page.waitForSelector('.prod-name', { timeout: 90000 });
    check('UPC-A распознан камерой и найден (после запроса 12-значной формы)', (await page.$eval('.prod-name', e => e.textContent)) === 'Тестовый UPC-A продукт', calls);
    check('UPC-A: сначала 13-значная форма, потом 12-значная', calls.indexOf('v3:0036000291452') >= 0 && calls.indexOf('v3:036000291452') > calls.indexOf('v3:0036000291452'), calls);
    check('UPC-A: кэш сохранён под сканированным кодом', await page.evaluate(() => new Promise(res => { const q = db.transaction('products').objectStore('products').get('0036000291452'); q.onsuccess = () => res(!!q.result && !q.result.negative); })));
    await browser.close();
  }

  // ———————— Сессия 4: пустая камера — ошибки, создание, ПОИСК ПО НАЗВАНИЮ ————————
  console.log('\n[Сессия 4] ручной ввод, ошибки базы, поиск по названию');
  {
    const browser = await launch(fakeCam(FIX.blank));
    const calls = [];
    const page = await openPage(browser, calls, { blockSearch: true });
    await openScanFromSheet(page);
    await openManual(page);
    await typeManual(page, BAD);
    await page.waitForSelector('#manualErr:not([hidden])', { timeout: 5000 });
    check('Неверная контрольная цифра → подсказка, сеть не вызвана', (await page.$eval('#manualErrTxt', e => e.textContent)).includes('Контрольная') && calls.length === 0);
    await typeManual(page, 'abc');
    check('Буквы в коде → подсказка о цифрах', (await page.$eval('#manualErrTxt', e => e.textContent)).includes('только цифры'));

    await typeManual(page, UNKNOWN);
    await page.waitForFunction(() => /не найден в базе/.test(document.getElementById('scan').textContent), { timeout: 20000 });
    check('Нет в базе → «не найден в базе» с предложением поиска по названию', !!(await page.$('#scan [data-act=byname]')));
    check('Нет в базе: проверены оба эндпоинта (v3 и v2)', calls.filter(c => c === 'v3:' + UNKNOWN).length === 1 && calls.filter(c => c === 'v2:' + UNKNOWN).length === 1, calls);

    // ——— поиск по названию: общие продукты ———
    await page.click('[data-act=byname]');
    await page.waitForSelector('#nameInput');
    await page.type('#nameInput', 'молоко');
    await page.waitForSelector('.name-row', { timeout: 5000 });
    const milkRows = await page.$$eval('.name-row .nr-name', els => els.map(e => e.textContent));
    check('«молоко» → в результатах «Молоко 3,2%»', milkRows.includes('Молоко 3,2%'), milkRows.slice(0, 6));
    await page.evaluate(() => { [...document.querySelectorAll('.name-row')].find(b => b.querySelector('.nr-name').textContent === 'Молоко 3,2%').click(); });
    await page.waitForSelector('.nutri-grid');
    check('Молоко 3,2%: 60 ккал на 100 г (из общей базы)', (await page.$eval('.nutri-grid', e => e.textContent)).includes('60'));
    check('Источник честно указан: «ориентировочно»', (await page.$eval('.src-badge', e => e.textContent)).includes('ориентировочно'));
    check('Штрихкод не приписан общему продукту', !(await page.$('.prod-barcode')));
    await page.$eval('#scanGr', i => { i.value = ''; });
    await page.type('#scanGr', '200');
    check('200 г молока → 120 ккал', (await page.$eval('#scanTot .t-kcal', e => e.textContent)) === '120 ккал');
    await page.click('#scanAdd');
    await sleep(500);
    const milk = await diaryLast(page, /^Молоко 3,2%/);
    check('Молоко добавлено в дневник: 200 г, 60 ккал/100 г', milk && milk.g === 200 && milk.k === 60, milk && { g: milk.g, k: milk.k, meal: milk.meal });

    // ——— офлайн: майонез и яйцо ———
    await openScanFromSheet(page);
    await openManual(page);
    await typeManual(page, UNKNOWN);
    await page.waitForFunction(() => /не найден в базе/.test(document.getElementById('scan').textContent), { timeout: 20000 });
    const cdp = await (await page.target()).createCDPSession();
    await setOnline(cdp, true);          // true = офлайн (эмуляция отключённой сети)
    await page.click('[data-act=byname]');
    await page.waitForSelector('#nameInput');
    await page.type('#nameInput', 'майонез 67');
    await page.waitForSelector('.name-row', { timeout: 5000 });
    const mayoRows = await page.$$eval('.name-row .nr-name', els => els.map(e => e.textContent));
    check('ОФЛАЙН: «майонез 67» → «Майонез «Провансаль» 67%»', mayoRows.some(n => /Провансаль/.test(n)), mayoRows);
    await page.evaluate(() => { [...document.querySelectorAll('.name-row')].find(b => /Провансаль/.test(b.querySelector('.nr-name').textContent)).click(); });
    await page.waitForSelector('.nutri-grid');
    await page.$eval('#scanGr', i => { i.value = ''; });
    await page.type('#scanGr', '30');
    check('Майонез 67%: 30 г → 188 ккал (627·0,3)', (await page.$eval('#scanTot .t-kcal', e => e.textContent)) === '188 ккал');
    await closeScanner(page);

    await openScanFromSheet(page);
    await openManual(page);
    await typeManual(page, UNKNOWN);
    await page.waitForFunction(() => /не найден в базе/.test(document.getElementById('scan').textContent), { timeout: 20000 });
    await page.click('[data-act=byname]');
    await page.waitForSelector('#nameInput');
    await page.type('#nameInput', 'яйцо');
    await page.waitForSelector('.name-row', { timeout: 5000 });
    const eggRows = await page.$$eval('.name-row .nr-name', els => els.map(e => e.textContent));
    check('ОФЛАЙН: «яйцо» → первым «Яйцо куриное (1 шт ≈ 50 г)»', /^Яйцо куриное/.test(eggRows[0]), eggRows.slice(0, 5));
    await page.evaluate(() => { [...document.querySelectorAll('.name-row')].find(b => /Яйцо куриное/.test(b.querySelector('.nr-name').textContent)).click(); });
    await page.waitForSelector('.nutri-grid');
    await page.$eval('#scanGr', i => { i.value = ''; });
    await page.type('#scanGr', '100');
    check('Яйцо: 100 г → 143 ккал', (await page.$eval('#scanTot .t-kcal', e => e.textContent)) === '143 ккал');
    await closeScanner(page);

    // ——— пустой поиск, неизвестное название ———
    await openScanFromSheet(page);
    await openManual(page);
    await typeManual(page, UNKNOWN);
    await page.waitForFunction(() => /не найден в базе/.test(document.getElementById('scan').textContent), { timeout: 20000 });
    await page.click('[data-act=byname]');
    await page.waitForSelector('#nameInput');
    await page.type('#nameInput', 'zzqqxx');
    await sleep(400);
    check('Неизвестное название → понятная подсказка, не ошибка', (await page.$eval('#nameResults', e => e.textContent)).includes('Ничего не найдено'));
    // сеть снова включена — проверяем создание продукта и обычный поиск
    await setOnline(cdp, false);
    await page.click('[data-act=backres]');             // назад к «не найден» → там кнопка создания
    await page.waitForSelector('[data-act=create]', { timeout: 5000 });
    await page.click('[data-act=create]');
    await page.waitForSelector('#fName');
    await page.type('#fName', 'Домашний творог');
    await page.type('#f_p', '17');
    await page.type('#f_f', '5');
    await page.type('#f_c', '3');
    await page.click('[data-act=saveForm]');
    await page.waitForFunction(() => document.querySelector('.nutri-grid') && /Домашний творог/.test(document.getElementById('scan').textContent), { timeout: 10000 });
    check('Ручной продукт: ккал по БЖУ (4·17+9·5+4·3=125)', (await page.$eval('.nutri-grid', e => e.textContent)).includes('125'));
    const inMine = await page.evaluate(() => S.mine.some(x => /Домашний творог/.test(x.n) && x.mine === 1));
    check('Ручной продукт сохранён в личной базе (S.mine, IndexedDB kv)', inMine);
    await closeScanner(page);
    await page.evaluate(() => document.querySelector('.nav-add').click());
    await page.waitForSelector('#q');
    await page.type('#q', 'творог');
    await sleep(350);
    check('Ручной продукт находится обычным поиском', (await page.evaluate(() => document.getElementById('res').textContent)).includes('Домашний творог'));
    await page.evaluate(() => { document.getElementById('q').value = ''; });
    await browser.close();
  }

  // ———————— Сессия 5: HTTP 429 / 503 ————————
  console.log('\n[Сессия 5] HTTP 429 и 503');
  {
    const browser = await launch(fakeCam(FIX.blank));
    const calls = [];
    const page = await openPage(browser, calls, { blockSearch: true });
    await openScanFromSheet(page);
    await openManual(page);
    await typeManual(page, RATE);
    await page.waitForFunction(() => /ограничила/.test(document.getElementById('scan').textContent), { timeout: 30000 });
    const rateText = await page.$eval('#scan .empty p', e => e.textContent);
    check('HTTP 429 → «Слишком много запросов», время из Retry-After (120 с)', /120 секунд/.test(rateText), rateText);
    check('429: резервный эндпоинт не вызывался', calls.filter(c => c === 'v2:' + RATE).length === 0, calls);
    await closeScanner(page);

    await openScanFromSheet(page);
    await openManual(page);
    await typeManual(page, DOWN);
    await page.waitForFunction(() => /недоступна/.test(document.getElementById('scan').textContent), { timeout: 60000 });
    check('HTTP 503 → «База временно недоступна»; без технических деталей', !/HTTP|503|<html>/.test(await page.$eval('#scan', e => e.textContent)));
    check('503 → сбой не выдан за «не найдено»', !(await page.$('#scan [data-act=byname]')));
    check('503 → v3 повторён 3 раза, резерв v2 — одна попытка', calls.filter(c => c === 'v3:' + DOWN).length === 3 && calls.filter(c => c === 'v2:' + DOWN).length === 1, calls.filter(c => c.indexOf(DOWN) >= 0));
    check('503 → доступна кнопка «Повторить» и ручной ввод', !!(await page.$('#scan [data-act=retry]')) && !!(await page.$('#scan [data-act=manual]')));
    await browser.close();
  }

  // ———————— Сессия 6: доступ к камере запрещён ————————
  console.log('\n[Сессия 6] доступ к камере запрещён');
  {
    const browser = await launch([]);
    const page = await openPage(browser, null);
    await page.evaluate(() => { navigator.mediaDevices.getUserMedia = () => Promise.reject(Object.assign(new Error('denied'), { name: 'NotAllowedError' })); });
    await openScanFromSheet(page);
    await page.waitForFunction(() => { const s = document.getElementById('scan'); return !!s && /Доступ к камере запрещён/.test(s.textContent); }, { timeout: 30000 });
    check('Запрет камеры → «Доступ к камере запрещён»', true);
    await page.click('#scan [data-act=manual]');
    await page.waitForSelector('#manualInput');
    check('Ручной ввод доступен после запрета камеры', true);
    await closeScanner(page);
    await browser.close();
  }

  // ———————— Сессия 7: камеры нет ————————
  console.log('\n[Сессия 7] камера отсутствует');
  {
    const browser = await launch(['--use-fake-ui-for-media-stream']);
    const page = await openPage(browser, null);
    await page.evaluate(() => { navigator.mediaDevices.getUserMedia = () => Promise.reject(Object.assign(new Error('nodev'), { name: 'NotFoundError' })); });
    await openScanFromSheet(page);
    await page.waitForFunction(() => { const s = document.getElementById('scan'); return !!s && /Камера не найдена/.test(s.textContent); }, { timeout: 30000 });
    check('Нет камеры → «Камера не найдена»; ручной ввод доступен', !!(await page.$('#scan [data-act=manual]')));
    await closeScanner(page);
    await browser.close();
  }

  const failed = results.filter(r => !r.ok);
  console.log(`\nИТОГО: ${results.length - failed.length}/${results.length} пройдено`);
  process.exit(failed.length ? 1 : 0);
})().catch(e => { console.error('E2E crashed:', e); process.exit(2); });
