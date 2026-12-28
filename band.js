/* Браслет E500 по Web Bluetooth: протокол Veepoo (сервис F0080001), без приложения производителя.
 * Работает в Chrome и Edge на компьютере и Android. Safari и iPhone Web Bluetooth не поддерживают —
 * там браслет подключает приложение AI Sports.
 *
 * Безопасность: отправляются только команды из белого списка — авторизация с заводским PIN 0000
 * и синхронизация времени, заряд, шаги, замеры пульса, SpO2 и HRV, чтение истории. Команды прошивки
 * (OAD/DFU) и канал обновления JieLi заблокированы. Единственная запись настроек — включение ночного
 * HRV и температуры (nightOn): меняются два флага в пакете, который браслет прислал сам.
 * Данные остаются в браузере. */
(function (root) {
  'use strict';
  var SVC = 'f0080001-0451-4000-b000-000000000000';
  var NOTIFY = 'f0080002-0451-4000-b000-000000000000';
  var WRITE = 'f0080003-0451-4000-b000-000000000000';
  var ALLOWED = { 0xA1: 1, 0xA0: 1, 0xA8: 1, 0xD0: 1, 0x80: 1, 0x89: 1, 0xDF: 1, 0xE0: 1, 0x93: 1 };   // DF/E0 — чтение истории и сна, 93 — замер ЭКГ
  /* Окна замера подобраны на настоящем E500 (04.12.2026): первые ~23 с браслет шлёт нули,
     затем значение «плывёт» и устаивается примерно к 60-й секунде. Поэтому замер — 90 с,
     а итог — медиана последней трети значений. */
  var KINDS = {
    hr: { title: 'Пульс', unit: 'уд/мин', seconds: 90 },
    spo2: { title: 'SpO2', unit: '%', seconds: 70 },
    hrv: { title: 'HRV', unit: 'мс', seconds: 90 },
    /* ЭКГ (проверено на E500 05.12.2026): 500 Гц, браслет сам заканчивает замер примерно за 40 с контакта
       и присылает итог: пульс, QT, QRS, SDNN и RMSSD в мс — это и есть разовый HRV. */
    ecg: { title: 'ЭКГ', unit: 'уд/мин', seconds: 90 }
  };

  function hex(b) { return Array.prototype.map.call(b, function (x) { return ('0' + x.toString(16)).slice(-2); }).join(''); }
  function zeros(n) { var a = new Uint8Array(n); return a; }

  /* Команды — чистые функции, проверяются тестами */
  function authPacket(date) {
    var d = date || new Date(), b = zeros(20);
    var tz = Math.round(-d.getTimezoneOffset() / 15);
    b[0] = 0xA1;                         // PIN 0000 в байтах 1–2; байт 3 = 0 — проверка, а не смена PIN
    b[4] = (d.getFullYear() >> 8) & 0xFF; b[5] = d.getFullYear() & 0xFF;
    b[6] = d.getMonth() + 1; b[7] = d.getDate(); b[8] = d.getHours(); b[9] = d.getMinutes(); b[10] = d.getSeconds();
    b[11] = 1; b[12] = 1; b[13] = tz & 0xFF;
    return b;
  }
  var CMD = {
    battery: function () { return new Uint8Array([0xA0, 0x00]); },
    steps: function () { return new Uint8Array([0xA8, 0x00]); },
    hrStart: function () { var b = zeros(20); b[0] = 0xD0; b[1] = 1; return b; },
    hrStop: function () { return new Uint8Array([0xD0, 0x00]); },
    spo2Start: function () { return new Uint8Array([0x80, 0x01, 0x02]); },
    spo2Stop: function () { return new Uint8Array([0x80, 0x02, 0x02]); },
    hrvStart: function () { var b = zeros(20); b[0] = 0x89; b[1] = 7; b[2] = 1; return b; },
    hrvStop: function () { var b = zeros(20); b[0] = 0x89; b[1] = 7; b[2] = 2; return b; },
    ecgStart: function () { var b = zeros(20); b[0] = 0x93; b[1] = 1; b[2] = 1; return b; },   // байт 3 = 0: без кривой, только показатели
    ecgStop: function () { var b = zeros(20); b[0] = 0x93; b[1] = 1; b[2] = 2; return b; },
    historyDay: function (day) { var b = zeros(20); b[0] = 0xDF; b[1] = 1; b[3] = day & 0xFF; return b; },   // 5-минутные записи дня (0 — сегодня)
    sleepDay: function (day) { return new Uint8Array([0xE0, day & 0xFF]); }
  };

  /* Настройки автоизмерений (пакет B8, как в SDK Veepoo): байт 1 — 2 чтение / 1 запись, байт 19 — индекс.
     Значения: 0 — не поддерживается, 1 — включено, 2 — выключено. */
  function settingState(x) { return x === 1 ? 'on' : x === 2 ? 'off' : x === 0 ? 'unsupported' : 'unknown'; }
  function nightOnPacket(read) {
    // из пакета, присланного браслетом, — пакет записи: меняются только флаг записи и один байт
    if (!read || read.length < 20 || read[0] !== 0xB8 || read[1] !== 2) return null;
    var idx = read[19], pos = idx === 0 ? 12 : idx === 1 ? 4 : -1;     // 0: ночной HRV, 1: температура
    if (pos < 0 || read[pos] !== 2) return null;                         // уже включено или не поддерживается
    var w = new Uint8Array(read.subarray(0, 20)); w[1] = 1; w[pos] = 1;
    return w;
  }

  /* Разбор уведомления браслета → событие */
  function parse(bytes) {
    var b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    var h = b[0], raw = hex(b);
    if (h === 0xA1 && b.length >= 10) {
      var ev = { type: 'auth', status: b[3], ok: b[3] === 1 || b[3] === 6, deviceNumber: (b[4] << 8) | b[5], firmware: [b[6], b[7], b[8]].map(function (x) { return ('0' + x.toString(16)).slice(-2); }).join('.'), raw: raw };
      if (b.length >= 18) ev.mac = Array.prototype.slice.call(b, 12, 18).map(function (x) { return ('0' + x.toString(16).toUpperCase()).slice(-2); }).join(':');
      return ev;
    }
    if (h === 0xA0 && b.length >= 8) return { type: 'battery', percent: b[5] === 1 ? b[6] : null, level: b[4], low: b[7] === 2, raw: raw };
    if (h === 0xA8 && b.length >= 6) {
      var s = ((b[1] << 24) >>> 0) + (b[2] << 16) + (b[3] << 8) + b[4];
      return { type: 'steps', steps: b[5] === 0 && s !== 0xFFFFFFFF ? s : 0, raw: raw };
    }
    if (h === 0xD0) {
      var bpm = b.length > 1 ? b[1] : 0, st = b.length > 5 ? b[5] : 0;
      if (st !== 0 && st !== 2 && st !== 3) return { type: 'busy', kind: 'hr', raw: raw };
      if (bpm === 1 || bpm === 2) return { type: 'notworn', kind: 'hr', raw: raw };
      if (bpm >= 30 && bpm <= 210) return { type: 'value', kind: 'hr', value: bpm, raw: raw };
      return { type: 'wait', kind: 'hr', raw: raw };
    }
    if (h === 0x80 && b.length >= 4) {
      if (b[1] === 0) return { type: 'unsupported', kind: 'spo2', raw: raw };
      var v = b[3], checking = b.length > 4 && (b[4] === 1 || b[4] === 2);
      if (v === 1) return { type: 'notworn', kind: 'spo2', raw: raw };
      if (checking) return { type: 'progress', kind: 'spo2', progress: b.length > 5 ? b[5] : 0, raw: raw };
      if (v >= 70 && v <= 100) return { type: 'value', kind: 'spo2', value: v, bpm: b.length >= 8 && b[6] === 6 ? b[7] : null, raw: raw };
      return { type: 'wait', kind: 'spo2', raw: raw };
    }
    if (h === 0x89 && b.length >= 5 && b[1] === 7) {
      if (b[2] === 2) return { type: 'stopped', kind: 'hrv', raw: raw };
      if (b[3] === 0) return { type: 'value', kind: 'hrv', value: b[4], raw: raw };
      if (b[3] === 4) return { type: 'notworn', kind: 'hrv', raw: raw };
      if (b[3] === 2) return { type: 'lowbattery', kind: 'hrv', raw: raw };
      return { type: 'busy', kind: 'hrv', raw: raw };
    }
    if (h === 0x93 && b.length >= 20 && b[1] === 1) {
      // ЭКГ (как в SDK Veepoo): байт 3 — 0 частота, 1 состояние раз в секунду, 5 часть итога, 4 конец, 3 сбой
      var t3 = b[3], dev = b[4] > 127 ? b[4] - 256 : b[4];
      if (t3 === 0) return { type: 'info', kind: 'ecg', frequency: b[5] << 8 | b[4], raw: raw };
      if (t3 === 1) {
        if (dev === -1) return { type: 'busy', kind: 'ecg', raw: raw };
        if (dev === -4) return { type: 'notworn', kind: 'ecg', raw: raw };
        if (dev === -3 || dev === 2) return { type: 'charging', kind: 'ecg', raw: raw };
        if (dev === -17 || dev === 3) return { type: 'lowbattery', kind: 'ecg', raw: raw };
        var st = { kind: 'ecg', progress: b[19], hrv: b[7] === 255 ? null : b[7], qtc: b[15] << 8 | b[14], raw: raw };
        if (b[12] !== 0) { st.type = 'nocontact'; return st; }
        if (b[6] >= 30 && b[6] <= 210) { st.type = 'value'; st.value = b[6]; return st; }
        st.type = 'wait'; return st;
      }
      if (t3 === 5) return { type: 'ecgpart', kind: 'ecg', part: b[4], of: b[5], bytes: Array.prototype.slice.call(b, 6, 20), raw: raw };
      if (t3 === 4) return { type: 'ecgdone', kind: 'ecg', raw: raw };
      if (t3 === 3) return { type: 'ecgfail', kind: 'ecg', raw: raw };
      return { type: 'other', raw: raw };
    }
    if (h === 0xA7 && b.length >= 20 && b[19] === 2) {
      // пакет возможностей №2 (разбор — по SDK Veepoo): память, режим тренировки, тип HRV
      return { type: 'caps', raw: raw, caps: {
        days: b[2] || null,                                   // сколько дней истории хранит браслет
        sport: b[5] !== 0,                                    // режим тренировки
        hrvAllDay: [3, 4, 6, 7, 8].indexOf(b[8]) > -1,        // HRV за день/ночь в истории
        hrvOnDemand: b[8] === 7 || b[8] === 8,                // разовый замер HRV по команде
        ecg: b[15] !== 0                                      // ЭКГ (тип в байте 15; у E500 — 11)
      } };
    }
    if (h === 0xB8 && b.length >= 20 && (b[1] === 1 || b[1] === 2)) {
      var set = { index: b[19], written: b[1] === 1 };
      if (b[19] === 0) { set.autoHr = settingState(b[4]); set.autoBp = settingState(b[5]); set.autoHrv = settingState(b[12]); }
      else if (b[19] === 1) { set.autoTemp = settingState(b[4]); }
      return { type: 'settings', settings: set, bytes: new Uint8Array(b.subarray(0, 20)), raw: raw };
    }
    if (h === 0xDF) return { type: 'history', part: 'df', end: b.length >= 3 && b[1] === 0xFF && b[2] === 0xFF, raw: raw.length > 80 ? raw.slice(0, 80) + '…' : raw };
    if (h === 0xE0) return { type: 'history', part: 'e0', end: b.length >= 2 && b[1] === 0, raw: raw };
    if (h === 0xA7 || h === 0xAD || h === 0xB8) return { type: 'functions', raw: raw };
    return { type: 'other', raw: raw };
  }

  /* ---------------- История браслета: 5-минутные записи (команда DF) ----------------
   * Браслет хранит несколько дней записей и отдаёт их блоками: заголовок (байт 3 = 0),
   * затем подпакеты с полезной нагрузкой, в конце — пакет FF FF. Нагрузка блока проверяется
   * CRC-16/MODBUS и состоит из полей «тег, длина, значение». Разбор повторяет SDK Veepoo
   * (протокол истории версии 5). */
  function crc16(bytes) {
    var crc = 0xFFFF;
    for (var i = 0; i < bytes.length; i++) {
      crc ^= bytes[i];
      for (var j = 0; j < 8; j++) crc = crc & 1 ? (crc >>> 1) ^ 0xA001 : crc >>> 1;
    }
    return crc & 0xFFFF;
  }
  function fromHex(h) { var a = new Uint8Array(h.length / 2); for (var i = 0; i < a.length; i++) a[i] = parseInt(h.substr(i * 2, 2), 16); return a; }
  function concat(a, b) { if (!a) return b; var c = new Uint8Array(a.length + b.length); c.set(a); c.set(b, a.length); return c; }

  function assembleBlocks(packets) {
    var out = [], head = null, payload = null, lastSub = -1, b1 = -1, b2 = -1, prevLen = 20, bad = 0;
    function flush() {
      if (head && payload && payload.length >= head.valid && crc16(payload.subarray(0, head.valid)) === head.crc) out.push({ head: head, payload: payload.subarray(0, head.valid) });
      else if (head && payload) bad++;
    }
    packets.forEach(function (p) {
      if (!p || p.length < 5) return;
      var end = p[1] === 0xFF && p[2] === 0xFF;
      if (!end && p[1] === b1 && p[2] === b2 && head) {                 // подпакет текущего блока
        var n = head.len - 4;
        if (n > 0 && n <= p.length - 4) {
          if (lastSub !== -1 && p[3] === lastSub) return;              // повтор того же подпакета
          lastSub = p[3]; payload = concat(payload, p.slice(4, 4 + n));
        } else { head = null; payload = null; lastSub = -1; }
        return;
      }
      flush();
      head = null; payload = null; lastSub = -1;
      if (!end && p.length >= 14 && p[3] === 0) {                       // заголовок нового блока
        var len = p[13] >= 4 ? p[13] : prevLen;
        head = { block: p[2] << 8 | p[1], total: p[5] << 8 | p[4], packets: p[6], day: p[7], dataType: p[9], valid: p[10], crc: p[12] << 8 | p[11], len: len };
        prevLen = len;
      }
      b1 = p[1]; b2 = p[2];
    });
    flush();
    return { blocks: out, bad: bad };
  }

  function arr(v) { return Array.prototype.slice.call(v); }
  function parseRecord(bytes, dataType) {
    var r = {}, i = 0;
    while (i < bytes.length) {
      var tag = bytes[i++];
      if (tag < 0xB1 || tag > 0xC6 || tag === 0xC0) break;              // неизвестный тег — конец записи
      if (i >= bytes.length) return null;
      var n = bytes[i++];
      if (i + n > bytes.length) return null;                           // обрезанное поле — запись отбрасывается, как в SDK
      var v = bytes.subarray(i, i + n); i += n;
      switch (tag) {
        case 0xB1: if (n !== 4 || (!v[0] && !v[1])) return r.time ? r : null; r.time = { month: v[0], day: v[1], hour: v[2], minute: v[3] }; break;
        case 0xB2: if (n >= 10) { r.steps = v[0] << 8 | v[1]; r.sport = v[2] << 8 | v[3]; r.distM = v[4] << 8 | v[5]; r.kcal = (v[6] << 8 | v[7]) / 10; r.pose = v[8]; r.wear = v[9]; } break;
        case 0xB3: r.sleepStates = arr(v); break;
        case 0xB4: r.hr = arr(v); break;                                // пульс по PPG, по минутам
        case 0xB5: r.heart = arr(v); break;
        case 0xB6: r.breath = arr(v); break;
        case 0xB7: r.hrvRaw = arr(v); break;
        case 0xB8: if (n >= 2) r.bp = [v[0], v[1]]; break;
        case 0xB9: r.spo2 = arr(v.subarray(0, Math.min(5, n))); if (n >= 10) r.apnea = arr(v.subarray(5, 10)); break;
        case 0xBF: r.met = v[0] / 10; break;
        case 0xC1: r.stress = v[0]; break;
        case 0xC3: if (n >= 4) { var base = (v[1] << 8 | v[0]) / 10, t = (v[3] << 8 | v[2]) / 10; if (base >= 12 && base <= 48 && t >= 12 && t <= 48) { r.baseTemp = base; r.temp = t; } } break;
        default: break;
      }
    }
    if (!r.time) return null;
    // HRV-индекс браслета: по 10 мгновенных значений пульса на минуту, 10 × среднее |Δ| (как в SDK)
    if (dataType === 1 && r.heart) { r.hrvIndex = r.heart.slice(0, 5); r.heart = null; }
    else if (r.hrvRaw && r.hrvRaw.length >= 51) {
      var rr = r.hrvRaw.slice(1, 51); r.hrvIndex = [];
      for (var m = 0; m < 5; m++) {
        var s = 0, c = 0, prev = -1;
        for (var k = m * 10; k < m * 10 + 10; k++) { var x = rr[k]; if (x < 30 || x > 210) continue; if (prev !== -1) { s += Math.abs(prev - x); c++; } prev = x; }
        r.hrvIndex.push(c ? Math.round(s * 10 / c) % 211 : 0);
      }
    }
    delete r.hrvRaw;
    return r;
  }

  /* Пакеты DF за один день → записи с временем. refDate — дата чтения, dayOffset — 0 сегодня, 1 вчера…
     Дату берём из самой записи (месяц и число), смещение дня — запасной вариант. */
  function decodeDay(hexPackets, dayOffset, refDate) {
    var packets = hexPackets.map(function (h) { return typeof h === 'string' ? fromHex(h) : h; });
    var ref = new Date(refDate || Date.now()), asm = assembleBlocks(packets), base = new Date(ref);
    base.setHours(0, 0, 0, 0); base.setDate(base.getDate() - (dayOffset || 0));
    var recs = [];
    asm.blocks.forEach(function (b) {
      var r = parseRecord(b.payload, b.head.dataType), tm = r && r.time;
      if (!r || tm.hour > 23 || tm.minute > 59) return;
      var t;
      if (tm.month >= 1 && tm.month <= 12 && tm.day >= 1 && tm.day <= 31) {
        t = new Date(ref.getFullYear(), tm.month - 1, tm.day, tm.hour, tm.minute);
        if (t - ref > 2 * 864e5) t.setFullYear(t.getFullYear() - 1);      // запись декабря, прочитанная в январе
      } else { t = new Date(base); t.setHours(tm.hour, tm.minute, 0, 0); }
      r.t = t.getTime(); delete r.time;
      recs.push(r);
    });
    recs.sort(function (a, b) { return a.t - b.t; });
    markHrArtifacts(recs);
    return { records: recs, blocks: asm.blocks.length, badBlocks: asm.bad };
  }

  /* Автозамер пульса E500 — одно значение раз в 10 минут (первая ячейка записи). Одиночный скачок
     на 50+ уд/мин от соседних замеров (в пределах 30 минут) — артефакт: браслет сняли или сдвинули
     во время замера (на настоящем браслете 03.12.2026: 74 → 193 → снят, давление 159/113). */
  function hrOf(r) { var v = (r.hr || []).filter(function (x) { return x >= 30 && x <= 210; }); return v.length ? v.reduce(function (a, b) { return a + b; }, 0) / v.length : null; }
  function markHrArtifacts(recs) {
    var pts = recs.map(function (r) { return { r: r, v: hrOf(r) }; }).filter(function (p) { return p.v != null; });
    pts.forEach(function (p, i) {
      var nb = [pts[i - 1], pts[i + 1]].filter(function (q) { return q && Math.abs(q.r.t - p.r.t) <= 30 * 60000; });
      if (nb.length && nb.every(function (q) { return Math.abs(p.v - q.v) > 50; })) p.r.hrArtifact = true;
    });
  }

  function pct(vals, p) { if (!vals.length) return null; var v = vals.slice().sort(function (a, b) { return a - b; }); return v[Math.min(v.length - 1, Math.floor(p * (v.length - 1)))]; }
  function meanOf(v) { return v.length ? v.reduce(function (a, b) { return a + b; }, 0) / v.length : null; }

  /* Сводка дня: шаги, пульс покоя (10-й перцентиль замеров в покое), ночные пульс, HRV-индекс, SpO2 и температура.
     «Ночь» — с 00:00 до 07:00 этого дня. */
  function summarizeDay(records) {
    var steps = 0, hr5 = [], night = { hrv: [], spo2: [], temp: [], hr: [] }, slots = {}, artifacts = 0;
    records.forEach(function (r) {
      steps += r.steps || 0;
      if (r.hrArtifact) artifacts++;
      var hrs = r.hrArtifact ? [] : (r.hr || []).filter(function (x) { return x >= 30 && x <= 210; });
      if (hrs.length) { slots[Math.floor(r.t / 600000)] = 1; if (!r.steps) hr5.push(meanOf(hrs)); }   // замер раз в 10 минут = 10 минут на руке
      var h = new Date(r.t).getHours();
      if (h < 7) {
        (r.hrvIndex || []).forEach(function (x) { if (x > 0) night.hrv.push(x); });
        (r.spo2 || []).forEach(function (x) { if (x >= 70 && x <= 100) night.spo2.push(x); });
        if (r.temp != null) night.temp.push(r.temp);
        hrs.forEach(function (x) { night.hr.push(x); });
      }
    });
    var round1 = function (v) { return v == null ? null : Math.round(v * 10) / 10; };
    return {
      records: records.length, steps: steps, wornHours: round1(Object.keys(slots).length / 6), hrArtifacts: artifacts,
      restingHr: hr5.length >= 6 ? Math.round(pct(hr5, 0.1)) : null,
      nightHr: night.hr.length ? Math.round(pct(night.hr, 0.5)) : null,
      nightHrvIndex: night.hrv.length >= 6 ? Math.round(meanOf(night.hrv)) : null,
      nightSpo2: night.spo2.length ? Math.round(meanOf(night.spo2)) : null,
      nightSpo2Min: night.spo2.length ? Math.min.apply(null, night.spo2) : null,
      nightTemp: night.temp.length ? round1(meanOf(night.temp)) : null
    };
  }

  /* Почасовая картина дня для графика и хранения в кабинете (24 строки, пустые часы — null) */
  function hourly(records) {
    var H = [];
    for (var i = 0; i < 24; i++) H.push({ h: i, steps: 0, hr: [], spo2: [], hrv: [], temp: [], n: 0 });
    records.forEach(function (r) {
      var o = H[new Date(r.t).getHours()]; o.n++; o.steps += r.steps || 0;
      if (!r.hrArtifact) (r.hr || []).forEach(function (x) { if (x >= 30 && x <= 210) o.hr.push(x); });
      (r.spo2 || []).forEach(function (x) { if (x >= 70 && x <= 100) o.spo2.push(x); });
      (r.hrvIndex || []).forEach(function (x) { if (x > 0) o.hrv.push(x); });
      if (r.temp != null) o.temp.push(r.temp);
    });
    var r1 = function (a) { return a.length ? Math.round(meanOf(a) * 10) / 10 : null; };
    return H.map(function (o) { return { h: o.h, n: o.n, steps: o.steps, hr: o.hr.length ? Math.round(meanOf(o.hr)) : null, spo2: o.spo2.length ? Math.round(meanOf(o.spo2)) : null, hrv: o.hrv.length ? Math.round(meanOf(o.hrv)) : null, temp: r1(o.temp) }; });
  }

  function isoDay(t) { var d = new Date(t); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }

  /* Все прочитанные дни → сводки по календарным датам (запись относится к дате из самой записи) */
  function digestHistory(days, refDate) {
    var byDate = {};
    days.forEach(function (d) {
      var dec = decodeDay(d.df || [], d.day, refDate);
      dec.records.forEach(function (r) { var k = isoDay(r.t); (byDate[k] = byDate[k] || { recs: [], bad: 0 }).recs.push(r); });
      if (dec.records.length) byDate[isoDay(dec.records[0].t)].bad += dec.badBlocks;
      d.blocks = dec.blocks; d.badBlocks = dec.badBlocks;
    });
    return Object.keys(byDate).sort().reverse().map(function (k) {
      var recs = byDate[k].recs.sort(function (a, b) { return a.t - b.t; });
      return { date: k, summary: summarizeDay(recs), hourly: hourly(recs), badBlocks: byDate[k].bad, first: recs[0].t, last: recs[recs.length - 1].t };
    });
  }

  /* Итог ЭКГ из частей (байты 6–19 каждой части, как EcgDiagnosis в SDK).
     Кроме интервалов браслет присылает собственную автоматическую оценку: отметки ритма (байты 1–8, по 2 бита
     на отметку, степень 1–3) и индексы 1–99 (байты 14–19). Это непроверенный алгоритм производителя — кабинет
     показывает его только с пометкой «не диагноз, нужна консультация врача». Расшифровку кодов ритма
     производитель не публикует, поэтому показываем код и степень, без названия болезни. 32 уровня риска
     (байты 20–51) без названий не разбираем. */
  var ECG_RHYTHM_CODES = [11, 12, 13, 14, 21, 22, 23, 33, 34, 42, 52, 63, 64];   // допустимые коды, как в SDK
  function ecgResult(parts) {
    var p = [];
    parts.slice().sort(function (a, b) { return a.part - b.part; }).forEach(function (x) { p = p.concat(x.bytes); });
    if (p.length < 68) return null;
    function le(i, n) { var v = 0; for (var k = n - 1; k >= 0; k--) v = v * 256 + p[i + k]; return v; }
    var rhythm = [];
    for (var i = 0; i < 8; i++) for (var j = 0; j < 4; j++) {
      var lvl = (p[1 + i] >> (6 - 2 * j)) & 3, code = (i + 1) * 10 + (j + 1);
      if (lvl && ECG_RHYTHM_CODES.indexOf(code) > -1) rhythm.push({ code: code, level: lvl });
    }
    function idx(v) { return v >= 1 && v <= 99 ? v : null; }
    return {
      bpm: p[9], hrvIndex: p[11], qt: le(12, 2), qrs: le(52, 2), sdnn: le(60, 4), rmssd: le(64, 4),
      assessment: {
        rhythm: rhythm,
        heartRisk: idx(p[14]), stress: idx(p[15]), fatigue: idx(p[16]),
        myocarditis: idx(p[17]), chd: idx(p[18]), atherosclerosis: idx(p[19])
      }
    };
  }

  /* Итог замера: медиана последней трети значений — к концу окна показания браслета устаиваются */
  function summarize(kind, values) {
    if (!values.length) return null;
    var v = values.slice(values.length > 6 ? values.length - Math.ceil(values.length / 3) : 0).sort(function (a, b) { return a - b; });
    var m = v.length % 2 ? v[(v.length - 1) / 2] : (v[v.length / 2 - 1] + v[v.length / 2]) / 2;
    return { kind: kind, value: Math.round(m), n: values.length, min: Math.min.apply(null, values), max: Math.max.apply(null, values) };
  }

  /* Файл сессии E500 Lab (Mac: `./e500 history|info|hr|spo2|ecg --out файл.json`) → то же, что кабинет
     получает по Bluetooth: история дней, устройство, заряд, шаги и итоги замеров. Пакеты в файле — сырые
     уведомления браслета, поэтому история разбирается тем же декодером и проходит ту же проверку CRC. */
  function importLab(json) {
    var j = typeof json === 'string' ? JSON.parse(json) : json;
    if (!j || typeof j !== 'object' || Array.isArray(j) || (j.tool && j.tool !== 'e500lab')) throw new Error('Это не файл E500 Lab');
    if (!j.history && !j.device && !(j.readings && j.readings.length)) throw new Error('В файле E500 Lab нет данных браслета');
    var at = Date.parse(j.finished || j.started || '') || Date.now(), ref = new Date(at);
    var ev = (j.events || []).filter(function (e) { return e && e.type === 'connected' && e.name; })[0];
    var d = j.device || {};
    var out = {
      at: at, command: j.command || '', file: true,
      device: { name: (ev && ev.name) || 'E500', number: d.device_number || null, firmware: d.firmware || '', mac: d.mac || '', id: j.device_id || '' },
      battery: null, steps: null, history: null, results: []
    };
    (j.readings || []).forEach(function (r) {
      if (r.kind === 'battery' && r.percent != null) out.battery = r.percent;
      if (r.kind === 'steps' && r.steps != null) out.steps = r.steps;
    });
    var hist = j.history;
    if (hist && typeof hist === 'object') {
      var days = [];
      for (var i = 0; i < 31; i++) {
        var df = hist['day' + i + '_df'], e0 = hist['day' + i + '_e0'];
        if (!df && !e0) continue;
        e0 = (e0 || []).map(fromHex);
        days.push({ day: i, df: df || [], e0: e0, sleepPackets: e0.filter(function (p) { return p.length >= 2 && p[1] !== 0; }).length });
      }
      if (days.length) {
        out.history = {
          status: 'done', at: at, file: true, days: digestHistory(days, ref), total: days.length,
          packets: days.reduce(function (a, x) { return a + x.df.length + x.e0.length; }, 0),
          badBlocks: days.reduce(function (a, x) { return a + (x.badBlocks || 0); }, 0),
          sleepRecorded: days.some(function (x) { return x.sleepPackets > 0; }),
          sleepPackets: days.reduce(function (a, x) { return a + x.sleepPackets; }, 0)
        };
      }
    }
    ['hr', 'spo2'].forEach(function (k) {
      var s = j['summary_' + k];
      if (s && s.value != null) out.results.push({ kind: k, value: s.value, n: s.n || 0, min: s.min != null ? s.min : s.value, max: s.max != null ? s.max : s.value, t: at, unit: KINDS[k].unit, title: KINDS[k].title, file: true });
    });
    var e = j.ecg_result;
    if (e && e.bpm >= 30 && e.bpm <= 210 && e.qt_ms != null) {
      var a = e.band_assessment || {}, ix = function (v) { return v >= 1 && v <= 99 ? v : null; };
      var ecg = { bpm: e.bpm, hrvIndex: e.hrv_index, qt: e.qt_ms, qrs: e.qrs_ms, sdnn: e.sdnn_ms, rmssd: e.rmssd_ms,
        assessment: { rhythm: (a.rhythm || []).filter(function (r) { return ECG_RHYTHM_CODES.indexOf(r.code) > -1 && r.level >= 1 && r.level <= 3; }),
          heartRisk: ix(a.heart_risk), stress: ix(a.stress), fatigue: ix(a.fatigue), myocarditis: ix(a.myocarditis), chd: ix(a.chd), atherosclerosis: ix(a.atherosclerosis) } };
      var sum = { kind: 'ecg', value: e.bpm, n: 0, min: e.bpm, max: e.bpm, ecg: ecg, t: at, unit: KINDS.ecg.unit, title: KINDS.ecg.title, file: true };
      if (e.rmssd_ms > 0 && e.rmssd_ms < 300) sum.rmssd = e.rmssd_ms;
      if (e.sdnn_ms > 0 && e.sdnn_ms < 300) sum.sdnn = e.sdnn_ms;
      out.results.push(sum);
    }
    return out;
  }

  /* ---------------- Подключение ---------------- */
  var subs = [];
  var S = { status: 'idle', device: null, battery: null, steps: null, measuring: null, live: null, samples: [], hint: '', results: [], error: '', log: [], unsupported: {}, settings: null, history: null };
  var dev = null, notifyCh = null, writeCh = null, authWait = null, timer = null, tick = null;
  var collector = null, settingsRaw = {}, settingWait = null, lastEmit = 0;

  function emit() { subs.forEach(function (f) { try { f(S); } catch (e) { /* подписчик сам отвечает за ошибки */ } }); }
  function note(dir, raw, what) { S.log.unshift({ t: Date.now(), dir: dir, raw: raw, what: what || '' }); S.log.length = Math.min(S.log.length, 40); }
  function supported() { return !!(root.navigator && root.navigator.bluetooth && root.isSecureContext !== false); }

  function send(bytes, what) {
    if (!writeCh) return Promise.reject(new Error('Браслет не подключён'));
    if (!ALLOWED[bytes[0]]) return Promise.reject(new Error('Команда заблокирована'));
    note('→', hex(bytes), what);
    var w = writeCh.writeValueWithResponse ? writeCh.writeValueWithResponse(bytes) : writeCh.writeValue(bytes);
    return w;
  }

  function onNotify(e) {
    var dv = e.target.value, b = new Uint8Array(dv.buffer, dv.byteOffset, dv.byteLength);
    var ev = parse(b);
    if (ev.type === 'history') {
      if (collector && collector.part === ev.part) {
        collector.packets.push(new Uint8Array(b)); collector.last = Date.now();
        if (S.history) S.history.packets++;
        if (ev.end) collector.done();
      }
      if (Date.now() - lastEmit > 300) { lastEmit = Date.now(); emit(); }      // сотни пакетов — не перерисовываем на каждый
      return;
    }
    note('←', ev.raw, ev.type);
    if (ev.type === 'settings') {
      if (!ev.settings.written) settingsRaw[ev.settings.index] = ev.bytes;
      S.settings = Object.assign(S.settings || {}, ev.settings); delete S.settings.index; delete S.settings.written;
      if (ev.settings.written && settingWait) settingWait();
    }
    else if (ev.type === 'auth' && authWait) { if (ev.ok) { S.device = Object.assign(S.device || {}, { number: ev.deviceNumber, firmware: ev.firmware, mac: ev.mac }); authWait.resolve(ev); } else authWait.reject(new Error('Браслет не принял PIN 0000 (код ' + ev.status + '). Отвяжите его от телефона в приложении GBand и попробуйте снова.')); authWait = null; }
    else if (ev.type === 'caps') { S.caps = ev.caps; if (!ev.caps.hrvOnDemand) S.unsupported.hrv = true; if (!ev.caps.ecg) S.unsupported.ecg = true; }
    else if (S.measuring && S.measuring.kind === 'ecg' && ev.kind === 'ecg') {
      var m = S.measuring; m.replied = true;
      if (ev.progress != null) m.progress = ev.progress;
      if (ev.type === 'value') { S.live = ev.value; S.samples.push(ev.value); if (ev.hrv) m.hrv.push(ev.hrv); S.hint = 'Есть контакт — держите палец, не двигайтесь'; }
      else if (ev.type === 'nocontact') S.hint = 'Коснитесь пальцем другой руки металлической части корпуса браслета и держите, пока идёт замер.';
      else if (ev.type === 'notworn') S.hint = 'Браслет не на руке — наденьте его плотно, датчиком к коже.';
      else if (ev.type === 'charging') S.hint = 'Браслет на зарядке — снимите его с зарядки для ЭКГ.';
      else if (ev.type === 'lowbattery') S.hint = 'Мало заряда для ЭКГ — поставьте браслет на зарядку.';
      else if (ev.type === 'busy') S.hint = 'Браслет занят автоматическим замером — подождите минуту и повторите.';
      else if (ev.type === 'ecgpart') { m.parts = m.parts.filter(function (x) { return x.part !== ev.part; }).concat([ev]); }
      else if (ev.type === 'ecgdone') { m.done = true; finishMeasure(); }
      else if (ev.type === 'ecgfail') { S.hint = 'Браслет не смог снять ЭКГ — держите палец неподвижно весь замер и повторите.'; finishMeasure(); }
    }
    else if (ev.type === 'battery') S.battery = ev.percent;
    else if (ev.type === 'steps') S.steps = ev.steps;
    else if (S.measuring && ev.kind === S.measuring.kind) {
      S.measuring.replied = true;
      if (ev.type === 'value') { S.live = ev.value; S.samples.push(ev.value); S.hint = ''; }
      else if (ev.type === 'notworn') {
        S.hint = 'Браслет не на руке или неплотно прилегает — наденьте его датчиком к коже. Замер перезапустится сам.';
        // E500 прекращает замер пульса, если не чувствует кожу (проверено на браслете 04.12.2026) — перезапускаем, пока идёт окно замера
        if (ev.kind === 'hr') setTimeout(function () { if (S.measuring && S.measuring.kind === 'hr') send(CMD.hrStart(), 'перезапуск: пульс').catch(function () { /* связь потеряна — покажет onGone */ }); }, 2000);
      }
      else if (ev.type === 'busy') S.hint = 'Браслет занят другим замером — подождите несколько секунд.';
      else if (ev.type === 'lowbattery') S.hint = 'Мало заряда для замера HRV — поставьте браслет на зарядку.';
      else if (ev.type === 'unsupported') { S.hint = 'Эта модель не поддерживает замер ' + KINDS[ev.kind].title + '.'; finishMeasure(); }
      else if (ev.type === 'progress') S.hint = 'Идёт замер… ' + ev.progress + '%';
    }
    emit();
  }

  function onGone(e) {
    if (e && e.target && dev && e.target !== dev) return;              // отключился прежний браслет, а не текущий
    clearTimeout(timer); clearInterval(tick);
    if (notifyCh && notifyCh.removeEventListener) notifyCh.removeEventListener('characteristicvaluechanged', onNotify);
    var m = S.measuring;
    if (authWait) { var w = authWait; authWait = null; w.reject(new Error('Браслет отключился во время подключения. Попробуйте ещё раз.')); }
    if (S.status !== 'idle') { S.status = 'idle'; S.measuring = null; S.hint = ''; S.error = S.error || 'Связь с браслетом потеряна. Подключите заново.'; emit(); }
    writeCh = null; notifyCh = null;
    if (m && m.resolve) m.resolve(null);                                // замер прерван — ожидающий код не должен висеть
  }

  function connect() {
    if (!supported()) return Promise.reject(new Error('Этот браузер не поддерживает Bluetooth. Откройте кабинет в Chrome или Edge на компьютере или Android.'));
    S.error = ''; S.status = 'connecting'; emit();
    return root.navigator.bluetooth.requestDevice({ filters: [{ namePrefix: 'E500' }, { services: [SVC] }], optionalServices: [SVC] })
      .then(function (d) {
        if (dev && dev !== d) dev.removeEventListener('gattserverdisconnected', onGone);
        dev = d; S.device = { name: d.name || 'E500', id: d.id }; S.unsupported = {}; S.caps = null; S.settings = null; S.history = null; S.fileDevice = null; settingsRaw = {};
        d.addEventListener('gattserverdisconnected', onGone);
        return d.gatt.connect();
      })
      .then(function (server) { return server.getPrimaryService(SVC); })
      .then(function (svc) { return Promise.all([svc.getCharacteristic(NOTIFY), svc.getCharacteristic(WRITE)]); })
      .then(function (ch) {
        notifyCh = ch[0]; writeCh = ch[1];
        notifyCh.addEventListener('characteristicvaluechanged', onNotify);
        return notifyCh.startNotifications();
      })
      .then(function () {
        var p = new Promise(function (res, rej) { var mine = authWait = { resolve: res, reject: rej }; setTimeout(function () { if (authWait === mine) { authWait.reject(new Error('Браслет не ответил на авторизацию. Возможно, он подключён к телефону — закройте GBand.')); authWait = null; } }, 8000); });
        return send(authPacket(), 'авторизация и время').then(function () { return p; });
      })
      .then(function () { S.status = 'connected'; emit(); return new Promise(function (r) { setTimeout(r, 900); }); })
      .then(function () { return refresh(); })
      .then(function () { return S; })
      .catch(function (err) {
        var cancelled = err && (err.name === 'NotFoundError' || /cancel/i.test(err.message || ''));
        S.status = 'idle'; S.error = cancelled ? '' : (err && err.message) || 'Не удалось подключиться';
        try { if (dev && dev.gatt.connected) dev.gatt.disconnect(); } catch (e) { /* уже отключён */ }
        emit();
        if (!cancelled) throw err;
        return S;
      });
  }

  function refresh() {
    return send(CMD.battery(), 'заряд').then(function () { return new Promise(function (r) { setTimeout(r, 400); }); }).then(function () { return send(CMD.steps(), 'шаги'); });
  }

  function measure(kind, seconds) {
    if (S.status !== 'connected') return Promise.reject(new Error('Сначала подключите браслет'));
    if (S.measuring) return Promise.reject(new Error('Уже идёт замер'));
    if (collector) return Promise.reject(new Error('Дождитесь конца чтения истории'));
    var k = KINDS[kind]; if (!k) return Promise.reject(new Error('Неизвестный замер'));
    if (S.unsupported[kind]) return Promise.reject(new Error('Этот браслет не поддерживает замер ' + k.title));
    var dur = seconds || k.seconds;
    S.measuring = { kind: kind, started: Date.now(), seconds: dur, parts: [], hrv: [], progress: 0 }; S.samples = []; S.live = null;
    S.hint = kind === 'ecg' ? 'Коснитесь пальцем другой руки металлической части корпуса браслета и держите' : 'Не двигайте рукой — идёт замер';
    emit();
    var start = kind === 'hr' ? CMD.hrStart() : kind === 'spo2' ? CMD.spo2Start() : kind === 'ecg' ? CMD.ecgStart() : CMD.hrvStart();
    var mine = S.measuring;
    return send(start, 'старт: ' + k.title).catch(function (err) {
      if (S.measuring === mine) { S.measuring = null; S.live = null; S.hint = ''; emit(); }   // команда не ушла — кнопки замера снова доступны
      throw err;
    }).then(function () {
      if (S.measuring !== mine) return null;                              // связь пропала, пока отправляли команду
      return new Promise(function (resolve) {
        tick = setInterval(emit, 1000);
        timer = setTimeout(function () { resolve(finishMeasure()); }, dur * 1000);
        S.measuring.resolve = resolve;
        // E500 молча игнорирует разовый замер HRV (проверено 04.12.2026): нет ответа за 12 с — модель его не поддерживает
        setTimeout(function () {
          if (S.measuring === mine && !mine.replied) finishMeasure();
        }, Math.min(12, dur - 0.5) * 1000);
      });
    });
  }

  function finishMeasure() {
    if (!S.measuring) return null;
    clearTimeout(timer); clearInterval(tick);
    var kind = S.measuring.kind, m = S.measuring;
    var stop = kind === 'hr' ? CMD.hrStop() : kind === 'spo2' ? CMD.spo2Stop() : kind === 'ecg' ? CMD.ecgStop() : CMD.hrvStop();
    if (!(kind === 'ecg' && m.done)) send(stop, 'стоп').catch(function () { /* браслет мог уже отключиться */ });
    var sum = summarize(kind, S.samples);
    if (kind === 'ecg') {
      // ЭКГ засчитываем только с итогом браслета: без него пульс по секундам есть, а HRV нет
      var ecg = m.done ? ecgResult(m.parts) : null;
      if (ecg && ecg.bpm >= 30 && ecg.bpm <= 210) {
        sum = sum || { kind: 'ecg', n: 0, min: ecg.bpm, max: ecg.bpm };
        sum.value = ecg.bpm; sum.ecg = ecg;
        if (ecg.rmssd > 0 && ecg.rmssd < 300) sum.rmssd = ecg.rmssd;
        if (ecg.sdnn > 0 && ecg.sdnn < 300) sum.sdnn = ecg.sdnn;
      } else {
        sum = null;
        if (m.replied && !/зарядке|заряда|занят|не на руке|не смог/.test(S.hint)) S.hint = 'ЭКГ не завершилась: браслету нужно около 40 секунд непрерывного контакта пальца. Повторите.';
      }
    }
    var resolve = m.resolve, replied = m.replied;
    S.measuring = null; S.live = null;
    if (sum) { sum.t = Date.now(); sum.unit = KINDS[kind].unit; sum.title = KINDS[kind].title; S.results.unshift(sum); S.results.length = Math.min(S.results.length, 50); S.hint = ''; }
    else if (!replied) {
      S.unsupported[kind] = true;
      S.hint = 'Браслет не отвечает на замер ' + KINDS[kind].title + ' — эта модель его не поддерживает.' + (kind === 'hrv' ? ' HRV браслет считает сам ночью; чтение ночных данных — следующий шаг.' : '');
    }
    else if (!/не на руке|занят|заряд|ЭКГ/.test(S.hint)) S.hint = 'Браслет не прислал значений. Проверьте, что он на руке, и повторите.';
    emit();
    if (resolve) resolve(sum);
    return sum;
  }

  /* Чтение истории: для каждого хранимого дня — 5-минутные записи (DF), затем сон (E0).
     Конец части — пакет-терминатор или 6 с тишины. Браслет отдаёт день за ~5–15 с. */
  function collect(part, cmd, what, idleMs) {
    return new Promise(function (resolve) {
      var iv = null;
      var c = collector = { part: part, packets: [], last: Date.now(), done: function () {
        if (collector !== c) return;
        clearInterval(iv); collector = null; resolve(c.packets);
      } };
      iv = setInterval(function () { if (Date.now() - c.last > idleMs || S.status !== 'connected') c.done(); }, 250);
      send(cmd, what).catch(function () { c.done(); });
    });
  }

  function readHistory() {
    if (S.status !== 'connected') return Promise.reject(new Error('Сначала подключите браслет'));
    if (S.measuring) return Promise.reject(new Error('Дождитесь конца замера'));
    if (S.history && S.history.status === 'reading') return Promise.reject(new Error('История уже читается'));
    var total = (S.caps && S.caps.days) || 3, days = [], ref = new Date();
    S.history = { status: 'reading', day: 0, total: total, packets: 0, started: Date.now() };
    emit();
    var chain = Promise.resolve();
    for (var i = 0; i < total; i++) (function (day) {
      chain = chain.then(function () {
        S.history.day = day; emit();
        return collect('df', CMD.historyDay(day), 'история, день −' + day, 6000).then(function (df) {
          return collect('e0', CMD.sleepDay(day), 'сон, день −' + day, 5000).then(function (e0) {
            days.push({ day: day, df: df, e0: e0, sleepPackets: e0.filter(function (p) { return p.length >= 2 && p[1] !== 0; }).length });
          });
        });
      });
    })(i);
    return chain.then(function () {
      if (S.status !== 'connected' && days.length < total) throw new Error('Связь прервалась во время чтения истории');
      var digest = digestHistory(days, ref);
      S.history = {
        status: 'done', at: ref.getTime(), days: digest, total: total,
        packets: days.reduce(function (a, d) { return a + d.df.length + d.e0.length; }, 0),
        badBlocks: days.reduce(function (a, d) { return a + (d.badBlocks || 0); }, 0),
        sleepRecorded: days.some(function (d) { return d.sleepPackets > 0; })
      };
      emit();
      return S.history;
    }).catch(function (err) {
      S.history = { status: 'error', error: (err && err.message) || 'Не удалось прочитать историю' };
      emit();
      throw err;
    });
  }

  /* Включить ночной HRV и автоизмерение температуры. Пишется только то, что браслет сам прислал,
     с двумя изменёнными байтами (см. nightOnPacket); ответ браслета подтверждает запись. */
  function nightOn() {
    if (S.status !== 'connected') return Promise.reject(new Error('Сначала подключите браслет'));
    var writes = [0, 1].map(function (i) { return nightOnPacket(settingsRaw[i]); }).filter(Boolean);
    if (!settingsRaw[0] || !settingsRaw[1]) return Promise.reject(new Error('Браслет не прислал свои настройки — переподключите его'));
    if (!writes.length) return Promise.resolve(S.settings);
    var chain = Promise.resolve();
    writes.forEach(function (w) {
      chain = chain.then(function () {
        return new Promise(function (res, rej) {
          var to = setTimeout(function () { settingWait = null; rej(new Error('Браслет не подтвердил настройку')); }, 5000);
          settingWait = function () { clearTimeout(to); settingWait = null; res(); };
          note('→', hex(w), 'настройка: ' + (w[19] === 0 ? 'ночной HRV' : 'температура'));
          (writeCh.writeValueWithResponse ? writeCh.writeValueWithResponse(w) : writeCh.writeValue(w)).catch(function (e) { clearTimeout(to); settingWait = null; rej(e); });
        });
      });
    });
    return chain.then(function () { emit(); return S.settings; });
  }

  /* Показать импортированный файл в разделе «Браслет», пока браслет не подключён по Bluetooth */
  function loadLab(imp) {
    if (S.status === 'connected') throw new Error('Отключите браслет, чтобы загрузить файл');
    S.fileDevice = imp.device; S.fileAt = imp.at;
    if (imp.history) S.history = imp.history;
    imp.results.forEach(function (r) { S.results.unshift(r); });
    S.results.length = Math.min(S.results.length, 50);
    if (imp.battery != null) S.battery = imp.battery;
    if (imp.steps != null) S.steps = imp.steps;
    emit();
    return imp;
  }

  function disconnect() {
    if (S.measuring) finishMeasure();
    if (collector) collector.done();
    try { if (dev && dev.gatt.connected) dev.gatt.disconnect(); } catch (e) { /* уже отключён */ }
    S.status = 'idle'; S.error = ''; emit();
  }

  root.ASPBand = {
    SVC: SVC, NOTIFY: NOTIFY, WRITE: WRITE, KINDS: KINDS, ALLOWED: ALLOWED,
    authPacket: authPacket, CMD: CMD, parse: parse, summarize: summarize, hex: hex,
    crc16: crc16, assembleBlocks: assembleBlocks, parseRecord: parseRecord, decodeDay: decodeDay, summarizeDay: summarizeDay,
    hourly: hourly, digestHistory: digestHistory, nightOnPacket: nightOnPacket, ecgResult: ecgResult,
    supported: supported, connect: connect, disconnect: disconnect, measure: measure, stop: finishMeasure, refresh: refresh,
    readHistory: readHistory, nightOn: nightOn, importLab: importLab, loadLab: loadLab,
    state: function () { return S; },
    on: function (f) { subs.push(f); return function () { subs = subs.filter(function (x) { return x !== f; }); }; }
  };
})(typeof window !== 'undefined' ? window : globalThis);
