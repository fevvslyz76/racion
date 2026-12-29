/* Рацион — конвейер поиска продукта по штрихкоду.
   Чистый модуль без DOM: все зависимости (fetch, кэш, таймеры, онлайн-статус)
   передаются извне, поэтому работает и в браузере, и в Node (тесты).

   Порядок: валидация → кэш IndexedDB → Open Food Facts v3 → резерв (v2, тот же
   каталог) → «не найдено» (с негативным кэшем) → ошибка с понятной категорией.
   Категории ошибок: offline | timeout | ratelimit | server | unknown. */
(function (global) {
  'use strict';

  const Core = (typeof module !== 'undefined' && module.exports && require('./barcode-core.js')) || global.RacionCore;

  const REFRESH_AFTER = 30 * 864e5; // запись старше этого — освежаем при возможности
  const NEG_TTL = 7 * 864e5;        // «товар не найден» запоминаем на неделю
  const MAX_RETRY_AFTER = 10000;    // длиннее — не ждём, сообщаем пользователю

  function cat(category, extra) {
    const e = new Error(category);
    e.category = category;
    if (extra) Object.assign(e, extra);
    return e;
  }

  function backoffMs(attempt, retryAfter, random) {
    let w = 700 * Math.pow(2, attempt - 1) + random() * 450; // экспонента + джиттер
    if (retryAfter != null && retryAfter !== '') {
      const s = parseFloat(retryAfter);
      if (Number.isFinite(s)) w = Math.max(w, s * 1000);
      else {
        const dt = Date.parse(retryAfter);
        if (!isNaN(dt)) w = Math.max(w, dt - Date.now());
      }
    }
    return Math.max(0, w);
  }

  function create(deps) {
    const fetchFn = deps.fetch;
    const cache = deps.cache;               // { get(code), put(rec) }
    const now = deps.now || (() => Date.now());
    const sleep = deps.sleep || (ms => new Promise(r => setTimeout(r, ms)));
    const random = deps.random || Math.random;
    const online = deps.online || (() => typeof navigator === 'undefined' || navigator.onLine !== false);
    const minGap = deps.minGap != null ? deps.minGap : 1100;   // троттлинг: не чаще ~1 запроса/1.1 с
    const timeoutMs = deps.timeoutMs || 10000;
    const attempts = deps.attempts || 3;
    const base = deps.baseUrl || 'https://world.openfoodfacts.org';
    const FIELDS = 'code,product_name,product_name_ru,brands,manufacturing_places,image_front_url,image_url,image_front_small_url,nutriments,serving_size,serving_quantity,nutrition_data_per,ingredients_text,ingredients_text_ru,categories_tags,lang';

    const inflight = new Map();   // дедупликация одновременных запросов
    let chain = Promise.resolve();
    let lastCall = -Infinity;

    function throttle() {
      const wait = () => Math.max(0, minGap - (now() - lastCall));
      const p = chain.then(() => sleep(wait()).then(() => { lastCall = now(); }));
      chain = p.catch(() => {});
      return p;
    }

    /* Один GET с таймаутом, повторами (429/5xx/сеть) и Retry-After.
       Возвращает {status, json} или {notFound:true}; бросает ошибку с category. */
    async function getJson(url) {
      if (!online()) throw cat('offline');
      let lastCategory = 'unknown';
      for (let attempt = 1; attempt <= attempts; attempt++) {
        await throttle();
        const ctl = typeof AbortController !== 'undefined' ? new AbortController() : { signal: undefined, abort() {} };
        const timer = setTimeout(() => ctl.abort(), timeoutMs);
        let retryAfter = null, retryable = false, res = null, json = null;
        try {
          res = await fetchFn(url, { signal: ctl.signal, headers: { Accept: 'application/json' }, credentials: 'omit' });
          if (res.status === 404) { clearTimeout(timer); return { notFound: true }; }
          if (res.status === 429 || res.status >= 500) {
            retryable = true;
            lastCategory = res.status === 429 ? 'ratelimit' : 'server';
            retryAfter = res.headers && res.headers.get ? res.headers.get('Retry-After') : null;
          } else if (!res.ok) {
            clearTimeout(timer);
            throw cat('unknown', { status: res.status });
          } else {
            json = await res.json();
          }
          clearTimeout(timer);
        } catch (err) {
          clearTimeout(timer);
          if (err && err.category) throw err;               // уже классифицировано
          lastCategory = (err && err.name === 'AbortError') ? 'timeout' : 'offline';
          retryable = true;
        }
        if (!retryable) {
          if (json == null) throw cat('unknown');
          return { status: res.status, json };
        }
        if (attempt >= attempts) throw cat(lastCategory, { status: res && res.status, retryAfter });
        const wait = backoffMs(attempt, retryAfter, random);
        if (retryAfter && wait > MAX_RETRY_AFTER) throw cat(lastCategory, { status: res && res.status, retryAfter });
        await sleep(wait);
      }
      throw cat(lastCategory);
    }

    /* Open Food Facts v3 — основной источник. */
    async function fetchV3(code) {
      const r = await getJson(base + '/api/v3/product/' + encodeURIComponent(code) + '?fields=' + FIELDS + '&lc=ru&cc=ru');
      if (r.notFound) throw cat('notfound');
      const j = r.json;
      if (!j || !j.product || j.status === 0 || j.status === 'failure') throw cat('notfound');
      return j;
    }
    /* Резерв: классический v2-эндпоинт того же каталога (другой маршрут — при сбое v3). */
    async function fetchV2(code) {
      const qs = 'fields=code,product_name,product_name_ru,brands,manufacturing_places,image_front_url,image_url,nutriments,serving_size,nutrition_data_per,ingredients_text_ru,ingredients_text&lc=ru';
      const r = await getJson(base + '/api/v2/product/' + encodeURIComponent(code) + '?' + qs);
      if (r.notFound) throw cat('notfound');
      const j = r.json;
      if (!j || !j.product || j.status === 0) throw cat('notfound');
      return j;
    }

    function merge(prod, cur, t) {
      const same = cur && JSON.stringify([cur.name, cur.k, cur.p, cur.f, cur.c, cur.brand, cur.image]) ===
        JSON.stringify([prod.name, prod.k, prod.p, prod.f, prod.c, prod.brand, prod.image]);
      return Object.assign({}, prod, {
        userMod: cur && cur.userMod ? cur.userMod : null,   // ручные правки не перезаписываем
        retrievedAt: t,
        updatedAt: same && cur && cur.updatedAt ? cur.updatedAt : t,
        createdAt: cur && cur.createdAt ? cur.createdAt : t,
        negative: false,
        mine: false
      });
    }

    async function fetchProduct(code) {
      let json = null, c = null, ra = null;
      try { json = await fetchV3(code); }
      catch (e) { c = e.category; ra = e.retryAfter || null; }
      if (c && c !== 'notfound' && c !== 'offline' && c !== 'ratelimit') {
        try { json = await fetchV2(code); c = null; ra = null; }     // резерв только при сбое сервера/таймауте
        catch (e2) { c = e2.category; ra = e2.retryAfter || null; }
      }
      return { json, category: c, retryAfter: ra };
    }

    async function run(code) {
      const rec = await Promise.resolve().then(() => cache.get(code)).catch(() => null);
      if (rec && rec.negative && now() < (rec.negativeUntil || 0)) {
        return { status: 'notfound', negative: true, fromCache: true };
      }
      if (rec && !rec.negative && rec.code) {
        const stale = now() - (rec.retrievedAt || 0) > REFRESH_AFTER;
        if (stale && !rec.mine) refresh(code);       // фон, не блокирует показ
        return { status: 'ok', product: rec, fromCache: true, stale: stale || undefined };
      }
      const { json, category, retryAfter } = await fetchProduct(code);
      if (category === 'notfound') {
        await cache.put({ code, negative: true, negativeUntil: now() + NEG_TTL, retrievedAt: now() });
        return { status: 'notfound', negative: true, fromCache: false };
      }
      if (category) {
        return { status: 'error', category, retryAfter };
      }
      const prod = Core.parseOFFProduct(json, { code });
      if (!prod) {
        await cache.put({ code, negative: true, negativeUntil: now() + NEG_TTL, retrievedAt: now() });
        return { status: 'notfound', negative: true, fromCache: false };
      }
      const rec2 = merge(prod, rec && !rec.negative ? rec : null, now());
      await cache.put(rec2);
      return { status: 'ok', product: rec2, fromCache: false };
    }

    /* Фоновое обновление устаревшей записи: не трогаем ручные правки и свои продукты. */
    function refresh(code) {
      const key = 'refresh:' + code;
      if (inflight.has(key)) return inflight.get(key);
      const task = (async () => {
        const { json, category } = await fetchProduct(code);
        if (category || !json) return null;
        const prod = Core.parseOFFProduct(json, { code });
        if (!prod) return null;
        const cur = await Promise.resolve().then(() => cache.get(code)).catch(() => null);
        if (!cur || cur.negative || cur.mine) return null;
        const rec2 = merge(prod, cur, now());
        await cache.put(rec2);
        return rec2;
      })().catch(() => null).finally(() => inflight.delete(key));
      inflight.set(key, task);
      return task;
    }

    /* Публичная точка входа. */
    function lookup(raw) {
      const v = Core.validateBarcode(raw);
      if (!v.ok) return Promise.resolve({ status: 'invalid', reason: v.reason, type: v.type });
      const code = v.code;
      if (inflight.has(code)) return inflight.get(code);   // дубликаты объединяем
      const task = run(code).catch(() => ({ status: 'error', category: 'unknown' }))
        .finally(() => inflight.delete(code));
      inflight.set(code, task);
      return task;
    }

    return { lookup, refresh, _fetchProduct: fetchProduct };
  }

  const api = { create, backoffMs, REFRESH_AFTER, NEG_TTL };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.RacionLookup = api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
