// Браузерный тест сохранности данных (реальный Chromium, сеть OFF не нужна).
// Запуск: python3 -m http.server 8080 (в корне) ; NODE_PATH=<папка с puppeteer-core и @sparticuz/chromium> node tests/e2e/data-safety.js
const puppeteer = require('puppeteer-core');
const chromium = require('@sparticuz/chromium');
const fs = require('fs'), os = require('os'), path = require('path');
const BASE = process.env.BASE_URL || 'http://localhost:8080/';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const iso = d => new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
const today = iso(new Date());
const results = [];
const check = (name, ok, extra) => { results.push(!!ok); console.log((ok ? '  ✓ ' : '  ✗ ') + name + (extra !== undefined ? '  ' + JSON.stringify(extra) : '')); };

function seedState() {
  const e = (n, k, p, f, c, g, meal) => ({ n, k, p, f, c, g, meal, u: 'г' });   // без id: проверяем миграцию
  return {
    v: 1, days: { [today]: [e('Овсянка на воде', 71, 2.5, 1.5, 12, 60, 0), e('Гречка варёная', 110, 4.2, 1.1, 21, 200, 1)] },
    mine: [], fav: [], recent: [], goals: { k: 2200, p: 150, f: 70, c: 240 }, theme: 'auto', usda: '', backup: '',
    appearance: { mode: 'light', accent: 'violet', custom: '#8b5cf6' },
    profile: { name: '', sex: '', age: '', height: '', weight: '', activity: 'moderate' }
  };
}
async function launch() {
  return puppeteer.launch({ executablePath: await chromium.executablePath(), headless: true,
    args: [...chromium.args, '--window-size=390,844'] });
}
async function newPage(b, { seed, init } = {}) {
  const p = await b.newPage();
  await p.setViewport({ width: 390, height: 844, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  p.on('pageerror', err => console.log('    [pageerror]', err.message));
  if (init) await p.evaluateOnNewDocument(init);
  await p.goto(BASE, { waitUntil: 'domcontentloaded' });
  if (seed) {
    await p.evaluate(async st => {
      await new Promise(r => { const q = indexedDB.deleteDatabase('racion'); q.onsuccess = q.onerror = q.onblocked = () => r(); });
      const db = await new Promise((res, rej) => { const q = indexedDB.open('racion', 3); q.onupgradeneeded = () => { const d = q.result; d.createObjectStore('kv'); d.createObjectStore('products', { keyPath: 'code' }); d.createObjectStore('backups', { autoIncrement: true }); }; q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });
      await new Promise((res, rej) => { const t = db.transaction('kv', 'readwrite'); t.objectStore('kv').put(st, 's'); t.oncomplete = res; t.onerror = () => rej(t.error); });
      db.close();
    }, seed);
    await p.reload({ waitUntil: 'domcontentloaded' });
  }
  await p.waitForFunction(() => document.querySelectorAll('#nv .tab').length === 3 && !!document.querySelector('#v *'), { timeout: 15000 });
  await sleep(500);
  return p;
}
// Читает состояние из IndexedDB напрямую (независимо от памяти страницы)
const readStored = p => p.evaluate(() => new Promise(res => {
  const q = indexedDB.open('racion', 3);
  q.onsuccess = () => { const db = q.result; const t = db.transaction(['kv', 'backups']); const g = t.objectStore('kv').get('s'); const bk = t.objectStore('backups').getAll();
    t.oncomplete = () => { db.close(); res({ s: g.result, backups: bk.result }); }; };
  q.onerror = () => res({ s: null, backups: [] });
}));
const entriesOf = st => Object.values((st && st.days) || {}).reduce((a, l) => a + l.length, 0);
const clickTab = (p, i) => p.evaluate(i => document.querySelectorAll('#nv .tab')[i].click(), i);
const waitText = (p, re, ms = 8000) => p.waitForFunction(src => new RegExp(src).test(document.body.innerText), { timeout: ms }, re.source);

(async () => {
  const b = await launch();
  try {
    console.log('\n[1] Сохранение после перезагрузки и миграция записей без id');
    let p = await newPage(b, { seed: seedState() });
    check('Старые записи без id получают id при загрузке', await p.evaluate(() => S.days[day].every(e => !!e.id)));
    // добавляем запись через поиск и карточку
    await p.evaluate(() => document.querySelector('.nav-add').click()); await sleep(400);
    await p.evaluate(() => document.querySelector('[data-a=add][data-i="0"]').click()); await sleep(400);
    await p.type('#q', 'Яйцо куриное'); await sleep(400);
    await p.evaluate(() => document.querySelector('.result-row').click()); await sleep(400);
    await p.evaluate(() => { const g = document.getElementById('gr'); g.value = '50'; g.dispatchEvent(new Event('input', { bubbles: true })); });
    await p.evaluate(() => document.querySelector('[data-a=now]').click()); await sleep(700);
    let st = await readStored(p);
    check('Новая запись попала в IndexedDB (kv/s)', entriesOf(st.s) === 3, entriesOf(st.s));
    await p.reload({ waitUntil: 'domcontentloaded' }); await sleep(800);
    check('После перезагрузки запись на месте', await p.evaluate(() => S.days[day].length === 3));
    await p.close();

    console.log('\n[2] Удаление записи создаёт копию «перед удалением»; копию можно восстановить');
    p = await newPage(b);
    await p.evaluate(() => document.querySelector('.entry').click()); await sleep(400);
    await p.evaluate(() => document.querySelector('[data-a=del]').click()); await sleep(600);
    st = await readStored(p);
    check('Запись удалена', entriesOf(st.s) === 2, entriesOf(st.s));
    check('Перед удалением создана копия', st.backups.some(x => x.reason === 'before-delete' && x.count === 3), st.backups.map(x => [x.reason, x.count]));
    // восстановление через профиль
    await clickTab(p, 2); await sleep(300);
    await p.evaluate(() => document.querySelector('[data-a=profgo][data-i=data]').click()); await sleep(800);
    const rowsN = await p.$$eval('#bkList .bk-row', e => e.length);
    check('В профиле видны копии', rowsN >= 1, rowsN);
    await p.evaluate(() => { const bt = [...document.querySelectorAll('#bkList [data-a=bkrestore]')].find(x => x); bt.click(); }); await sleep(400);
    await p.evaluate(() => document.getElementById('dlgOk').click()); await sleep(900);
    st = await readStored(p);
    check('После восстановления снова 3 записи', entriesOf(st.s) === 3, entriesOf(st.s));
    await p.close();

    console.log('\n[3] Импорт: неверный файл не меняет данные; корректный — заменяет и сохраняет копию');
    p = await newPage(b);
    const bad = path.join(os.tmpdir(), 'racion-bad.json');
    fs.writeFileSync(bad, JSON.stringify({ v: 1, days: { 'not-a-date': [{ n: 'x' }] }, mine: [] }));
    await clickTab(p, 2); await sleep(300);
    await p.evaluate(() => document.querySelector('[data-a=profgo][data-i=data]').click()); await sleep(600);
    const inp = await p.$('#imp'); await inp.uploadFile(bad); await sleep(500);
    await waitText(p, /Неподходящий файл/);
    st = await readStored(p);
    check('Неверный файл: данные не изменились', entriesOf(st.s) === 3, entriesOf(st.s));
    await p.evaluate(() => document.getElementById('dlgOk').click()); await sleep(300);
    const good = path.join(os.tmpdir(), 'racion-good.json');
    fs.writeFileSync(good, JSON.stringify({ v: 2, days: { [today]: [{ n: 'Тест', k: 100, p: 1, f: 1, c: 1, g: 100, meal: 2 }] }, mine: [], fav: [], recent: [], goals: { k: 2000, p: 100, f: 60, c: 200 } }));
    const inp2 = await p.$('#imp'); await inp2.uploadFile(good); await sleep(500);
    await p.waitForFunction(() => /Заменить текущие данные/.test(document.getElementById('dlgT').textContent), { timeout: 5000 });
    await p.evaluate(() => document.getElementById('dlgOk').click()); await sleep(900);
    st = await readStored(p);
    check('Корректный файл заменил записи', entriesOf(st.s) === 1 && st.s.days[today][0].n === 'Тест', entriesOf(st.s));
    check('Перед заменой создана копия «перед заменой»', st.backups.some(x => x.reason === 'before-import'));
    await p.close();

    console.log('\n[4] Сбой хранилища: пустой дневник не показывается, запись не перезаписывается');
    // Подмена indexedDB.open: запрос сразу завершается ошибкой (как в приватном режиме / при сбое браузера)
    const failOpen = () => { const orig = indexedDB.open.bind(indexedDB); indexedDB.open = (name, ...a) => { if (name !== 'racion') return orig(name, ...a); const fake = {}; setTimeout(() => { fake.onerror && fake.onerror({ target: fake }); }, 0); return fake; }; };
    p = await newPage(b, { init: failOpen });
    await sleep(600);
    check('При сбое открытия показан экран ошибки, а не пустой дневник', await p.evaluate(() => /Данные не загружены/.test(document.body.innerText) && !document.querySelector('.ring')));
    await p.close();
    // проверяем хранилище отдельной страницей без подмены: данные должны остаться целыми
    const chk = await newPage(b);
    st = await readStored(chk);
    check('Сбой не стёр и не перезаписал сохранённые данные', entriesOf(st.s) === 1, entriesOf(st.s));
    await chk.close();

    console.log('\n[5] Две вкладки: изменение в одной появляется в другой без перезагрузки');
    const a = await newPage(b, { seed: seedState() });
    const c = await newPage(b);
    await a.evaluate(() => document.querySelector('.nav-add').click()); await sleep(400);
    await a.evaluate(() => document.querySelector('[data-a=add][data-i="1"]').click()); await sleep(400);
    await a.type('#q', 'Яйцо куриное'); await sleep(400);
    await a.evaluate(() => document.querySelector('.result-row').click()); await sleep(400);
    await a.evaluate(() => { const g = document.getElementById('gr'); g.value = '60'; g.dispatchEvent(new Event('input', { bubbles: true })); });
    await a.evaluate(() => document.querySelector('[data-a=now]').click()); await sleep(1200);
    check('Вторая вкладка получила новую запись', await c.evaluate(() => S.days[day].length === 3), await c.evaluate(() => S.days[day].length));
    await a.close(); await c.close();

    console.log('\n[6] Работа офлайн: приложение открывается из кэша и показывает данные');
    p = await newPage(b, { seed: seedState() });
    await p.evaluate(() => navigator.serviceWorker.ready.then(() => true));
    await sleep(1500);
    await p.setOfflineMode(true);
    await p.reload({ waitUntil: 'domcontentloaded' }); await sleep(1200);
    check('Офлайн: оболочка загружается', await p.evaluate(() => document.querySelectorAll('#nv .tab').length === 3));
    check('Офлайн: записи дня видны', await p.evaluate(() => /Овсянка/.test(document.body.innerText)));
    await p.setOfflineMode(false);
    await p.close();
  } catch (e) {
    console.log('E2E error:', e.message); results.push(false);
  } finally {
    await b.close();
  }
  const bad2 = results.filter(x => !x).length;
  console.log(`\nИТОГО: ${results.length - bad2}/${results.length}`);
  process.exit(bad2 ? 1 : 0);
})();
