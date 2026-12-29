/* Рацион — ядро штрихкодов и разбора продуктов.
   Чистые функции без доступа к DOM/IndexedDB — работают и в браузере, и в Node (тесты). */
(function (global) {
  'use strict';

  /* ————— очистка / проверка цифр ————— */
  function digitsOnly(s) { return String(s == null ? '' : s).replace(/[\s\-]/g, ''); }
  function isAllDigits(s) { return /^\d+$/.test(s); }

  /* ————— Контрольная сумма GS1 (EAN/UPC) —————
     Веса чередуются 3,1,3,1… справа налево (без контрольной цифры).
     Единая формула верна для EAN-13, EAN-8, UPC-A, UPC-E (после расширения). */
  function checkDigit(data) {
    let sum = 0;
    for (let i = 0; i < data.length; i++) {
      const fromRight = data.length - i;            // 1..n
      const weight = (fromRight % 2 === 1) ? 3 : 1;  // нечётные справа → 3
      sum += (+data[i]) * weight;
    }
    return (10 - (sum % 10)) % 10;
  }
  function checkDigitOk(code) {
    if (!/^\d+$/.test(code)) return false;
    const data = code.slice(0, -1);
    return checkDigit(data) === (+code[code.length - 1]);
  }

  /* ————— Расширение UPC-E (6/7/8 цифр) в 12-значный UPC-A ————— */
  function expandUPCE(code) {
    let N, m, hasCheck;
    if (code.length === 8) { N = +code[0]; m = code.slice(1, 7); hasCheck = true; }
    else if (code.length === 7) { N = +code[0]; m = code.slice(1, 7); hasCheck = false; }
    else if (code.length === 6) { N = 0; m = code; hasCheck = false; }
    else return null;
    if (!/^\d{6}$/.test(m)) return null;
    const d = m;
    const last = +d[5];
    let body;
    if (last <= 2) body = N + d[0] + d[1] + d[2] + d[5] + '0000' + d[3] + d[4];
    else if (last === 3) body = N + d[0] + d[1] + d[2] + d[3] + '00000' + d[4];
    else if (last === 4) body = N + d[0] + d[1] + d[2] + d[3] + d[4] + '00000';
    else body = N + d[0] + d[1] + d[2] + d[3] + d[4] + d[5] + '0000';
    const ck = checkDigit(body);
    if (hasCheck && ck !== (+code[code.length - 1])) return null;
    return body + ck; // 12-значный UPC-A
  }

  /* ————— Валидация и нормализация штрихкода —————
     Принимает EAN-13, EAN-8, UPC-A (12), UPC-E (6/7/8).
     Возвращает {ok, type, code (каноничный EAN-13), reason}. */
  function validateBarcode(raw) {
    const s = digitsOnly(raw);
    if (!s) return { ok: false, reason: 'empty' };
    if (!isAllDigits(s)) return { ok: false, reason: 'notdigits' };
    if (s.length > 14) return { ok: false, reason: 'length' };
    let type = null, normalized = null;

    if (s.length === 13) {
      type = 'EAN-13';
      if (!checkDigitOk(s)) return { ok: false, reason: 'checksum', type };
      normalized = s;
    } else if (s.length === 12) {
      type = 'UPC-A';
      if (!checkDigitOk(s)) return { ok: false, reason: 'checksum', type };
      normalized = '0' + s; // → EAN-13
    } else if (s.length === 8) {
      if (checkDigitOk(s)) { type = 'EAN-8'; normalized = s; }
      else {
        const upc = expandUPCE(s);
        if (upc && checkDigitOk(upc)) { type = 'UPC-E'; normalized = '0' + upc; }
        else return { ok: false, reason: 'checksum', type: 'EAN-8/UPC-E' };
      }
    } else if (s.length === 6 || s.length === 7) {
      const upc = expandUPCE(s);
      if (upc) { type = 'UPC-E'; normalized = '0' + upc; }
      else return { ok: false, reason: 'format', type: 'UPC-E' };
    } else if (s.length === 14) {
      // GTIN-14 — берём 13 значащих (без ведущего индикатора), если контрольная сходится
      if (checkDigitOk(s.slice(1))) { type = 'GTIN-14'; normalized = s.slice(1); }
      else return { ok: false, reason: 'checksum', type: 'GTIN-14' };
    } else {
      return { ok: false, reason: 'length' };
    }
    return { ok: true, type, code: normalized, raw: s };
  }

  /* ————— Числа из ответа OFF ————— */
  function numOrNull(v) {
    if (v == null || v === '') return null;
    const n = parseFloat(v);
    if (!Number.isFinite(n) || n < 0) return null;
    return n;
  }
  function firstBrand(v) {
    if (!v) return null;
    let s = Array.isArray(v) ? (v.find(Boolean) || '') : String(v);
    s = String(s).replace(/^[a-z]{2}:/i, '').split(',')[0].trim();
    return s || null;
  }
  function firstNonEmpty(v) {
    if (!v) return null;
    if (Array.isArray(v)) { for (const x of v) { const s = String(x || '').trim(); if (s) return s; } return null; }
    const s = String(v).trim();
    return s || null;
  }

  /* ————— Полнота и достоверность ————— */
  function completeness(o) {
    const total = 4;
    let score = 0;
    if (o.hasK) score++;
    if (o.hasP) score++;
    if (o.hasF) score++;
    if (o.hasC) score++;
    let frac = score / total;
    if (o.k != null && (o.k > 900 || o.k <= 0)) frac *= 0.6;
    if (!o.macroPlausible) frac *= 0.7;
    return Math.max(0, Math.min(1, frac));
  }
  function completenessLabel(frac) {
    if (frac >= 0.999) return { key: 'full', text: 'Полные данные' };
    if (frac >= 0.5) return { key: 'partial', text: 'Частичные данные' };
    return { key: 'low', text: 'Мало данных' };
  }

  /* ————— Разбор продукта Open Food Facts (v3) —————
     Возвращает унифицированный объект продукта Рациона или null.
     НЕ трактует отсутствующие значения как ноль: hasX показывает наличие. */
  function parseOFFProduct(json, opts) {
    opts = opts || {};
    if (!json) return null;
    const p = json.product || json;
    if (!p) return null;
    // Название: русское → основное → родовое (ru/основное) → английское → сокращённое.
    // Раньше продукт без product_name_ru/product_name отбрасывался как «не найдено».
    let nm = firstNonEmpty(p.product_name_ru) || firstNonEmpty(p.product_name) ||
      firstNonEmpty(p.generic_name_ru) || firstNonEmpty(p.generic_name) ||
      firstNonEmpty(p.product_name_en) || firstNonEmpty(p.abbreviated_product_name);
    const brandGuess = firstBrand(p.brands);
    const hasNutri = !!(p.nutriments && Object.keys(p.nutriments).length);
    if (!nm) {
      // Без названия — только если есть хоть какая-то полезная информация
      if (!brandGuess && !hasNutri) return null;
      nm = brandGuess ? brandGuess + ' (название не указано)' : 'Продукт без названия';
    }

    const u = p.nutriments || {};
    // Энергия: сначала ккал, иначе кДж/4.184, иначе из макро
    let k = numOrNull(u['energy-kcal_100g']);
    if (k == null && u.energy_100g != null) { const j = numOrNull(u.energy_100g); if (j != null) k = j / 4.184; }
    const p100 = numOrNull(u.proteins_100g);
    const f100 = numOrNull(u.fat_100g);
    const c100 = numOrNull(u.carbohydrates_100g);
    const sumMacro = (p100 || 0) + (f100 || 0) + (c100 || 0);
    const macroPlausible = sumMacro <= 105.0001;

    let kFinal = k, hasK = k != null;
    if (kFinal == null) {
      const km = 4 * (p100 || 0) + 9 * (f100 || 0) + 4 * (c100 || 0);
      if (km > 0 && (p100 != null || f100 != null || c100 != null)) { kFinal = km; hasK = true; }
    }
    if (kFinal != null && (kFinal > 950 || kFinal <= 0)) kFinal = null;
    const hasP = p100 != null, hasF = f100 != null, hasC = c100 != null;
    const suspicious = (kFinal != null && (kFinal > 900)) || !macroPlausible;

    const brand = firstBrand(p.brands);
    const manufacturer = firstNonEmpty(p.manufacturing_places) || brand;
    const image = firstNonEmpty(p.image_front_url) || firstNonEmpty(p.image_url) || firstNonEmpty(p.image_front_small_url);
    const basis = (p.nutrition_data_per === 'serving') ? 'serving' : '100g';
    const serving = firstNonEmpty(p.serving_size) || firstNonEmpty(p.serving_quantity) || null;
    const complete = completeness({ hasK, hasP, hasF, hasC, k: kFinal, macroPlausible });

    return {
      code: p.code || json.code || opts.code || null,
      name: nm,
      nameMissing: nm.indexOf('(название не указано)') >= 0 || nm === 'Продукт без названия',
      nameRu: firstNonEmpty(p.product_name_ru) || null,
      brand: brand || null,
      manufacturer: manufacturer || null,
      image: image ? String(image) : null,
      k: kFinal, p: p100, f: f100, c: c100,
      hasK, hasP, hasF, hasC,
      basis, serving: serving ? String(serving) : null,
      source: 'Open Food Facts',
      sourceUrl: 'https://world.openfoodfacts.org/product/' + encodeURIComponent(p.code || opts.code || ''),
      complete, suspicious, macroPlausible,
      ingredients: firstNonEmpty(p.ingredients_text_ru) || firstNonEmpty(p.ingredients_text) || null,
      categories: Array.isArray(p.categories_tags) ? p.categories_tags : null,
      mine: false, userMod: null
    };
  }

  /* ————— Варианты написания кода для запроса в базу —————
     UPC-A (12 цифр) в базе может храниться и с ведущим нулём (13), и без него.
     Возвращаем канонический код первым, затем альтернативу. */
  function altCodes(code) {
    const c = String(code || '');
    const out = [c];
    if (c.length === 13 && c[0] === '0') out.push(c.slice(1));       // UPC-A как 12 цифр
    return out;
  }

  /* ————— Применение ручных правок пользователя ————— */
  function withUserMod(prod) {
    if (!prod || !prod.userMod) return prod;
    const m = prod.userMod;
    const out = Object.assign({}, prod, {
      k: m.k != null ? m.k : prod.k,
      p: m.p != null ? m.p : prod.p,
      f: m.f != null ? m.f : prod.f,
      c: m.c != null ? m.c : prod.c,
      hasK: m.k != null ? true : prod.hasK,
      hasP: m.p != null ? true : prod.hasP,
      hasF: m.f != null ? true : prod.hasF,
      hasC: m.c != null ? true : prod.hasC
    });
    out.complete = completeness({ hasK: out.hasK, hasP: out.hasP, hasF: out.hasF, hasC: out.hasC, k: out.k, macroPlausible: out.macroPlausible });
    return out;
  }

  /* ————— Пересчёт на произвольную массу (г) —————
     Отсутствующие макро → 0 (честно, без выдумки; неполнота показывается отдельно). */
  function scaleNutrition(prod, grams) {
    const g = Math.max(0, Number(grams) || 0);
    const f = x => (x == null ? 0 : x) * g / 100;
    return { k: f(prod.k), p: f(prod.p), f: f(prod.f), c: f(prod.c) };
  }

  /* ————— Слияние нескольких источников: берём самые полные значения —————
     Если один из источников — пользовательский (mine), он приоритетен. */
  function mergeProducts(list) {
    const arr = (list || []).filter(Boolean);
    if (!arr.length) return null;
    if (arr.length === 1) return arr[0];
    const mine = arr.find(p => p.mine);
    const base = mine || arr.slice().sort((a, b) => (b.complete || 0) - (a.complete || 0))[0];
    const out = Object.assign({}, base);
    for (const p of arr) {
      if (p === base) continue;
      ['k', 'p', 'f', 'c'].forEach(key => {
        if (out[key] == null && p[key] != null) out[key] = p[key];
        if (out['has' + key.toUpperCase()] === false && p['has' + key.toUpperCase()] === true) {
          out['has' + key.toUpperCase()] = true;
        }
      });
      if (!out.image && p.image) out.image = p.image;
      if (!out.brand && p.brand) out.brand = p.brand;
      if (!out.manufacturer && p.manufacturer) out.manufacturer = p.manufacturer;
    }
    out.complete = completeness({ hasK: out.hasK, hasP: out.hasP, hasF: out.hasF, hasC: out.hasC, k: out.k, macroPlausible: out.macroPlausible });
    return out;
  }

  /* ————— Русское склонение: plural(n, [один, два, пять]) ————— */
  function plural(n, forms) {
    const a = Math.abs(n) % 100, b = a % 10;
    if (a > 10 && a < 20) return forms[2];
    if (b > 1 && b < 5) return forms[1];
    if (b === 1) return forms[0];
    return forms[2];
  }

  /* ————— Форматирование числа (ru) ————— */
  function fmt(n, dp) {
    if (n == null || !Number.isFinite(n)) return '—';
    const v = Math.round((+n) * 10) / 10;
    if (dp === 0) return String(Math.round(v));
    return v.toLocaleString('ru-RU', { maximumFractionDigits: 1 });
  }

  /* ————— Ввод нутриентов пользователем —————
     Пустое поле = «нет данных» (null), а не ноль. Нечисловое, отрицательное
     или нефинитное значение — ошибка. Запятая и точка допускаются. */
  function parseNutrientInput(str, max) {
    const s = String(str == null ? '' : str).trim().replace(',', '.');
    if (s === '') return { empty: true, value: null };
    if (!/^(\d+(\.\d+)?|\.\d+)$/.test(s)) return { error: 'nan' };
    const v = parseFloat(s);
    if (!Number.isFinite(v) || v < 0) return { error: 'negative' };
    if (max != null && v > max) return { error: 'range' };
    return { value: v, empty: false };
  }

  /* Применяет ручные правки пользователя (userMod) поверх данных из базы.
     Правка имеет приоритет; пустая правка помечает значение как отсутствующее. */
  function applyUserEdits(prod) {
    const m = prod && prod.userMod;
    if (!m) return prod;
    const q = Object.assign({}, prod);
    ['k', 'p', 'f', 'c'].forEach(x => {
      if (Object.prototype.hasOwnProperty.call(m, x)) {
        q[x] = m[x];
        q['has' + x.toUpperCase()] = m[x] != null;
      }
    });
    if (m.name) q.name = m.name;
    if (Object.prototype.hasOwnProperty.call(m, 'brand')) q.brand = m.brand || null;
    q.macroPlausible = (q.p || 0) + (q.f || 0) + (q.c || 0) <= 105.0001;
    q.suspicious = (q.k != null && q.k > 900) || !q.macroPlausible;
    q.complete = completeness({ hasK: q.hasK, hasP: q.hasP, hasF: q.hasF, hasC: q.hasC, k: q.k, macroPlausible: q.macroPlausible });
    q.edited = true;
    return q;
  }

  /* Есть ли хоть какие-то данные о питательности (иначе добавлять нельзя без правки). */
  function hasAnyNutrition(p) {
    return !!(p && (p.hasK || p.hasP || p.hasF || p.hasC));
  }

  const Core = {
    digitsOnly, isAllDigits, checkDigit, checkDigitOk, expandUPCE, validateBarcode,
    numOrNull, firstBrand, firstNonEmpty, completeness, completenessLabel,
    parseOFFProduct, withUserMod, applyUserEdits, hasAnyNutrition, parseNutrientInput, altCodes,
    scaleNutrition, mergeProducts, plural, fmt
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = Core;
  if (global) global.RacionCore = Core;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
