/* Тесты Рацион (без зависимостей): node tests/run.js
   Покрывают чистую логику штрихкодов, конвейер поиска (ошибки, кэш, дедупликацию,
   повторы, Retry-After, резерв) и правила валидации нутриентов.
   Камера, IndexedDB и реальная сеть здесь НЕ тестируются — см. README. */
'use strict';
const assert = require('assert');
const path = require('path');
const Core = require(path.join(__dirname, '..', 'barcode-core.js'));
const Lookup = require(path.join(__dirname, '..', 'product-lookup.js'));

let passed = 0, failed = 0;
const queue = [];
function test(name, fn) { queue.push({ name, fn }); }

/* ———————————— штрихкоды ———————————— */
test('EAN-13: валидный код принимается', () => {
  const v = Core.validateBarcode('4006381333931');
  assert.strictEqual(v.ok, true); assert.strictEqual(v.code, '4006381333931'); assert.strictEqual(v.type, 'EAN-13');
});
test('EAN-13: неверная контрольная сумма отклоняется', () => {
  const v = Core.validateBarcode('4006381333932');
  assert.strictEqual(v.ok, false); assert.strictEqual(v.reason, 'checksum');
});
test('EAN-8: валидный код принимается', () => {
  const v = Core.validateBarcode('96385074');
  assert.strictEqual(v.ok, true); assert.strictEqual(v.type, 'EAN-8');
});
test('UPC-A: 12 цифр нормализуются в EAN-13 с ведущим нулём', () => {
  const v = Core.validateBarcode('036000291452');
  assert.strictEqual(v.ok, true); assert.strictEqual(v.type, 'UPC-A'); assert.strictEqual(v.code, '0036000291452');
});
test('UPC-A: неверная контрольная сумма отклоняется', () => {
  assert.strictEqual(Core.validateBarcode('036000291453').ok, false);
});
test('UPC-E: 8-значный код раскрывается в UPC-A и проверяется', () => {
  // Построим валидный UPC-E: раскрываем тестовое тело и берём его контрольную цифру.
  let found = null;
  for (let i = 0; i < 1000000 && !found; i += 7919) {
    const body = String(i).padStart(6, '0');
    const up = Core.expandUPCE('0' + body + '0');
    if (!up) continue;
    const cd = up[11];
    const candidate = '0' + body + cd;
    // Берём код, который валиден только как UPC-E (не проходит проверку EAN-8).
    if (Core.expandUPCE(candidate) && Core.checkDigitOk(Core.expandUPCE(candidate)) && !Core.checkDigitOk(candidate)) { found = candidate; break; }
  }
  assert.ok(found, 'не удалось построить тестовый UPC-E');
  const v = Core.validateBarcode(found);
  assert.strictEqual(v.ok, true); assert.strictEqual(v.type, 'UPC-E');
});
test('Некорректные строки: буквы, пусто, слишком длинно, неверная длина', () => {
  assert.strictEqual(Core.validateBarcode('').reason, 'empty');
  assert.strictEqual(Core.validateBarcode('40063813339a1').reason, 'notdigits');
  assert.strictEqual(Core.validateBarcode('123456789012345').reason, 'length');
  assert.strictEqual(Core.validateBarcode('12345').ok, false);
});
test('Пробелы и дефисы в коде игнорируются', () => {
  assert.strictEqual(Core.validateBarcode('400 6381-333931').ok, true);
});

/* ———————————— разбор Open Food Facts ———————————— */
test('parseOFFProduct: русское название, бренд, kcal, БЖУ', () => {
  const p = Core.parseOFFProduct({ product: {
    code: '4000417025005', product_name_ru: 'Паста ореховая', product_name: 'Nutella', brands: 'Ferrero,Nutella',
    nutriments: { 'energy-kcal_100g': 539, proteins_100g: 6.3, fat_100g: 30.9, carbohydrates_100g: 57.5 },
    image_front_url: 'https://images.openfoodfacts.org/x.jpg' } }, { code: '4000417025005' });
  assert.strictEqual(p.name, 'Паста ореховая');
  assert.strictEqual(p.brand, 'Ferrero');
  assert.strictEqual(p.k, 539); assert.strictEqual(p.hasK, true); assert.strictEqual(p.hasP, true);
  assert.strictEqual(p.complete, 1);
});
test('parseOFFProduct: кДж переводятся в ккал (÷4.184), не умножаются', () => {
  const p = Core.parseOFFProduct({ product: { code: '1', product_name: 'X', nutriments: { energy_100g: 2255 } } }, { code: '1' });
  assert.strictEqual(Math.round(p.k), 539);
});
test('parseOFFProduct: отсутствующее значение НЕ становится нулём', () => {
  const p = Core.parseOFFProduct({ product: { code: '2', product_name: 'Без БЖУ', nutriments: { 'energy-kcal_100g': 100 } } }, { code: '2' });
  assert.strictEqual(p.hasK, true); assert.strictEqual(p.hasP, false); assert.strictEqual(p.p, null);
  assert.ok(p.complete < 1, 'неполные данные должны снижать completeness');
});
test('parseOFFProduct: продукт без названия отбрасывается', () => {
  assert.strictEqual(Core.parseOFFProduct({ product: { code: '3', nutriments: {} } }, { code: '3' }), null);
});
test('parseOFFProduct: подозрительные значения помечаются (БЖУ > 105 г)', () => {
  const p = Core.parseOFFProduct({ product: { code: '4', product_name: 'Плохой', nutriments: { proteins_100g: 80, fat_100g: 60, carbohydrates_100g: 30 } } }, { code: '4' });
  assert.strictEqual(p.macroPlausible, false); assert.strictEqual(p.suspicious, true);
});
test('scaleNutrition: 200 ккал/100 г при 50 г = 100 ккал; дробные граммы', () => {
  const t = Core.scaleNutrition({ k: 200, p: 10, f: 4, c: 30 }, 50);
  assert.strictEqual(t.k, 100); assert.strictEqual(t.p, 5); assert.strictEqual(t.f, 2); assert.strictEqual(t.c, 15);
  assert.ok(Math.abs(Core.scaleNutrition({ k: 200 }, 42.5).k - 85) < 1e-9);
});
test('scaleNutrition: отсутствующие значения считаются нулём только в итоге, но hasX сохраняется', () => {
  const prod = { k: 100, hasK: true, p: null, hasP: false };
  assert.strictEqual(Core.scaleNutrition(prod, 100).p, 0);
  assert.strictEqual(prod.hasP, false);
});

/* ———————————— ручной ввод и правки ———————————— */
test('parseNutrientInput: пусто = null (нет данных), а не 0', () => {
  const r = Core.parseNutrientInput('   ');
  assert.strictEqual(r.empty, true); assert.strictEqual(r.value, null);
});
test('parseNutrientInput: запятая как разделитель; ноль — это реальное значение', () => {
  assert.strictEqual(Core.parseNutrientInput('2,5').value, 2.5);
  const z = Core.parseNutrientInput('0');
  assert.strictEqual(z.value, 0); assert.strictEqual(z.empty, false);
});
test('parseNutrientInput: отрицательные, нечисловые, нефинитные и слишком большие отклоняются', () => {
  assert.strictEqual(Core.parseNutrientInput('-5').error, 'nan');
  assert.strictEqual(Core.parseNutrientInput('abc').error, 'nan');
  assert.strictEqual(Core.parseNutrientInput('1e400').error, 'nan');
  assert.strictEqual(Core.parseNutrientInput('950', 900).error, 'range');
});
test('applyUserEdits: правка имеет приоритет, пустая правка делает значение отсутствующим', () => {
  const base = { name: 'Творог', brand: 'A', k: 100, p: 10, f: 5, c: 3, hasK: true, hasP: true, hasF: true, hasC: true, macroPlausible: true, userMod: { k: 120, p: null } };
  const e = Core.applyUserEdits(base);
  assert.strictEqual(e.k, 120); assert.strictEqual(e.hasK, true);
  assert.strictEqual(e.p, null); assert.strictEqual(e.hasP, false);
  assert.strictEqual(e.f, 5); // не правили — остаётся из базы
  assert.strictEqual(e.edited, true);
});
test('applyUserEdits: без правок возвращает продукт как есть', () => {
  const p = { name: 'X', k: 1 };
  assert.strictEqual(Core.applyUserEdits(p), p);
});
test('hasAnyNutrition: продукт без единого показателя не даёт добавлять', () => {
  assert.strictEqual(Core.hasAnyNutrition({ hasK: false, hasP: false, hasF: false, hasC: false }), false);
  assert.strictEqual(Core.hasAnyNutrition({ hasK: false, hasP: true }), true);
});
test('plural / fmt: русские формы и десятичная запятая', () => {
  const forms = ['грамм', 'грамма', 'граммов'];
  assert.strictEqual(Core.plural(1, forms), 'грамм');
  assert.strictEqual(Core.plural(2, forms), 'грамма');
  assert.strictEqual(Core.plural(5, forms), 'граммов');
  assert.strictEqual(Core.plural(21, forms), 'грамм');
  assert.strictEqual(Core.plural(11, forms), 'граммов');
  assert.strictEqual(Core.fmt(42.5), '42,5');
  assert.strictEqual(Core.fmt(null), '—');
});

/* ———————————— конвейер поиска ———————————— */
function makeResp(status, body, headers) {
  const h = headers || {};
  return { status, ok: status >= 200 && status < 300, headers: { get: k => (h[k] != null ? String(h[k]) : null) }, json: async () => body };
}
function memCache(seed) {
  const m = new Map(Object.entries(seed || {}));
  const c = { store: m, puts: 0,
    get: async code => (m.has(code) ? JSON.parse(JSON.stringify(m.get(code))) : null),
    put: async rec => { c.puts++; m.set(rec.code, JSON.parse(JSON.stringify(rec))); } };
  return c;
}
const OFF_OK = { status: 'success', product: { code: '4000417025005', product_name_ru: 'Шоколадная паста', brands: 'Ferrero',
  nutriments: { 'energy-kcal_100g': 539, proteins_100g: 6.3, fat_100g: 30.9, carbohydrates_100g: 57.5 } } };
const CODE = '4000417025005';
function harness(handler, opts) {
  opts = opts || {};
  const calls = [];
  const fetch = (url, o) => {
    calls.push(url);
    return handler(url, o, calls.length);
  };
  let t = opts.t || 1e12;
  const cache = opts.cache || memCache();
  const pipe = Lookup.create({
    fetch, cache, now: () => t, sleep: () => Promise.resolve(), random: () => 0,
    online: opts.online || (() => true), minGap: 0, timeoutMs: opts.timeoutMs || 1000, attempts: 3,
  });
  return { pipe, calls, cache, setNow: v => { t = v; } };
}

test('Конвейер: продукт найден → сохранён в кэш; повтор — без сети', async () => {
  const h = harness(() => makeResp(200, OFF_OK));
  const r1 = await h.pipe.lookup(CODE);
  assert.strictEqual(r1.status, 'ok'); assert.strictEqual(r1.fromCache, false);
  assert.strictEqual(r1.product.name, 'Шоколадная паста');
  assert.strictEqual(h.cache.puts, 1);
  const r2 = await h.pipe.lookup(CODE);
  assert.strictEqual(r2.status, 'ok'); assert.strictEqual(r2.fromCache, true);
  assert.strictEqual(h.calls.length, 1, 'второй поиск не должен ходить в сеть');
});
test('Конвейер: продукт не найден (404) → «не найдено» и негативный кэш', async () => {
  const h = harness(() => makeResp(404, {}));
  const r = await h.pipe.lookup(CODE);
  assert.strictEqual(r.status, 'notfound');
  const r2 = await h.pipe.lookup(CODE);
  assert.strictEqual(r2.status, 'notfound'); assert.strictEqual(r2.fromCache, true);
  assert.strictEqual(h.calls.length, 1);
});
test('Конвейер: status 0 в ответе = не найдено, а не ошибка сети', async () => {
  const h = harness(() => makeResp(200, { status: 0, status_verbose: 'product not found' }));
  assert.strictEqual((await h.pipe.lookup(CODE)).status, 'notfound');
});
test('Конвейер: негативный кэш истекает — товар запрашивается снова', async () => {
  const h = harness(() => makeResp(404, {}));
  await h.pipe.lookup(CODE);
  h.setNow(1e12 + Lookup.NEG_TTL + 1);
  await h.pipe.lookup(CODE);
  assert.strictEqual(h.calls.length, 2);
});
test('Конвейер: товар без нутриентов → статус ok, hasK=false (не выдумываем)', async () => {
  const h = harness(() => makeResp(200, { status: 'success', product: { code: CODE, product_name: 'Соль морская' } }));
  const r = await h.pipe.lookup(CODE);
  assert.strictEqual(r.status, 'ok'); assert.strictEqual(r.product.hasK, false); assert.strictEqual(r.product.k, null);
});
test('Конвейер: 429 дважды, затем 200 → успех после повторов', async () => {
  const h = harness((u, o, n) => (n <= 2 ? makeResp(429, {}, { 'Retry-After': '0' }) : makeResp(200, OFF_OK)));
  const r = await h.pipe.lookup(CODE);
  assert.strictEqual(r.status, 'ok'); assert.strictEqual(h.calls.length, 3);
});
test('Конвейер: 429 с большим Retry-After → категория ratelimit без долгого ожидания и без резерва', async () => {
  const h = harness(() => makeResp(429, {}, { 'Retry-After': '120' }));
  const r = await h.pipe.lookup(CODE);
  assert.strictEqual(r.status, 'error'); assert.strictEqual(r.category, 'ratelimit');
  assert.strictEqual(r.retryAfter, '120', 'Retry-After должен дойти до интерфейса');
  assert.strictEqual(h.calls.length, 1, 'при 429 резервный эндпоинт не дёргаем');
});
test('Конвейер: 503 на v3 → резерв v2 срабатывает и даёт результат', async () => {
  const h = harness((url) => (url.includes('/api/v3/') ? makeResp(503, {}) : makeResp(200, { status: 1, product: OFF_OK.product })));
  const r = await h.pipe.lookup(CODE);
  assert.strictEqual(r.status, 'ok');
  assert.ok(h.calls.some(u => u.includes('/api/v2/')), 'должен быть вызван резервный v2');
});
test('Конвейер: 500 на всех эндпоинтах → категория server', async () => {
  const h = harness(() => makeResp(500, {}));
  const r = await h.pipe.lookup(CODE);
  assert.strictEqual(r.status, 'error'); assert.strictEqual(r.category, 'server');
});
test('Конвейер: таймаут (AbortController) → категория timeout', async () => {
  const h = harness((url, o) => new Promise((_, rej) => {
    o.signal.addEventListener('abort', () => { const e = new Error('aborted'); e.name = 'AbortError'; rej(e); });
  }), { timeoutMs: 15 });
  const r = await h.pipe.lookup(CODE);
  assert.strictEqual(r.status, 'error'); assert.strictEqual(r.category, 'timeout');
});
test('Конвейер: нет сети (navigator offline) → offline без единого запроса', async () => {
  const h = harness(() => makeResp(200, OFF_OK), { online: () => false });
  const r = await h.pipe.lookup(CODE);
  assert.strictEqual(r.status, 'error'); assert.strictEqual(r.category, 'offline');
  assert.strictEqual(h.calls.length, 0);
});
test('Конвейер: сетевой сбой fetch (TypeError) → offline после повторов', async () => {
  const h = harness(() => { throw new TypeError('Failed to fetch'); });
  const r = await h.pipe.lookup(CODE);
  assert.strictEqual(r.category, 'offline');
  assert.ok(h.calls.length >= 2, 'должны быть повторы');
});
test('Конвейер: офлайн, но продукт уже в кэше → открывается без сети', async () => {
  const cache = memCache({ [CODE]: { code: CODE, name: 'Кэш', k: 500, hasK: true, retrievedAt: 1e12, negative: false } });
  const h = harness(() => makeResp(200, OFF_OK), { online: () => false, cache });
  const r = await h.pipe.lookup(CODE);
  assert.strictEqual(r.status, 'ok'); assert.strictEqual(r.fromCache, true); assert.strictEqual(h.calls.length, 0);
});
test('Конвейер: неверный штрихкод → invalid, сеть не трогаем', async () => {
  const h = harness(() => makeResp(200, OFF_OK));
  const r = await h.pipe.lookup('4006381333932');
  assert.strictEqual(r.status, 'invalid'); assert.strictEqual(h.calls.length, 0);
});
test('Конвейер: одновременные запросы одного кода дедуплицируются', async () => {
  const h = harness(() => makeResp(200, OFF_OK));
  const [a, b] = await Promise.all([h.pipe.lookup(CODE), h.pipe.lookup(CODE)]);
  assert.strictEqual(a.status, 'ok'); assert.strictEqual(b.status, 'ok');
  assert.strictEqual(h.calls.length, 1);
});
test('Кэш: устаревшая запись отдаётся сразу и обновляется в фоне; правки пользователя сохраняются', async () => {
  const old = { code: CODE, name: 'Старое', k: 1, hasK: true, p: 1, hasP: true, f: 1, hasF: true, c: 1, hasC: true,
    retrievedAt: 1e12 - Lookup.REFRESH_AFTER - 10, updatedAt: 1, negative: false, mine: false, userMod: { k: 777 } };
  const cache = memCache({ [CODE]: old });
  const h = harness(() => makeResp(200, OFF_OK), { cache });
  const r = await h.pipe.lookup(CODE);
  assert.strictEqual(r.status, 'ok'); assert.strictEqual(r.stale, true);
  await h.pipe.refresh(CODE);
  const saved = cache.store.get(CODE);
  assert.strictEqual(saved.name, 'Шоколадная паста', 'данные обновлены из базы');
  assert.deepStrictEqual(saved.userMod, { k: 777 }, 'ручная правка сохранилась');
});
test('Кэш: свой продукт (mine) никогда не перезаписывается обновлением из базы', async () => {
  const mine = { code: CODE, name: 'Моя запеканка', k: 300, hasK: true, retrievedAt: 1, mine: true, negative: false };
  const cache = memCache({ [CODE]: mine });
  const h = harness(() => makeResp(200, OFF_OK), { cache });
  await h.pipe.refresh(CODE);
  assert.strictEqual(cache.store.get(CODE).name, 'Моя запеканка');
  assert.strictEqual(h.calls.length, 1, 'запрос был, но запись не тронута');
});

async function run() {
  for (const t of queue) {
    try { await t.fn(); passed++; console.log('  ✓ ' + t.name); }
    catch (e) { failed++; console.log('  ✗ ' + t.name + '\n      ' + (e && e.message)); }
  }
  console.log(`\n${passed} пройдено, ${failed} провалено`);
  process.exit(failed ? 1 : 0);
}
run();
