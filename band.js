/* Браслет E500 по Web Bluetooth: протокол Veepoo (сервис F0080001), без приложения производителя.
 * Работает в Chrome и Edge на компьютере и Android. Safari и iPhone Web Bluetooth не поддерживают —
 * там браслет подключает приложение AI Sports.
 *
 * Безопасность: отправляются только команды из белого списка — авторизация с заводским PIN 0000
 * и синхронизация времени, заряд, шаги, замеры пульса, SpO2 и HRV. Команды прошивки (OAD/DFU),
 * канал обновления JieLi и изменение настроек браслета заблокированы. Данные остаются в браузере. */
(function (root) {
  'use strict';
  var SVC = 'f0080001-0451-4000-b000-000000000000';
  var NOTIFY = 'f0080002-0451-4000-b000-000000000000';
  var WRITE = 'f0080003-0451-4000-b000-000000000000';
  var ALLOWED = { 0xA1: 1, 0xA0: 1, 0xA8: 1, 0xD0: 1, 0x80: 1, 0x89: 1 };
  /* Окна замера подобраны на настоящем E500 (04.12.2026): первые ~23 с браслет шлёт нули,
     затем значение «плывёт» и устаивается примерно к 60-й секунде. Поэтому замер — 90 с,
     а итог — медиана последней трети значений. */
  var KINDS = {
    hr: { title: 'Пульс', unit: 'уд/мин', seconds: 90 },
    spo2: { title: 'SpO2', unit: '%', seconds: 70 },
    hrv: { title: 'HRV', unit: 'мс', seconds: 90 }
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
    hrvStop: function () { var b = zeros(20); b[0] = 0x89; b[1] = 7; b[2] = 2; return b; }
  };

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
    if (h === 0xA7 && b.length >= 20 && b[19] === 2) {
      // пакет возможностей №2 (разбор — по SDK Veepoo): память, режим тренировки, тип HRV
      return { type: 'caps', raw: raw, caps: {
        days: b[2] || null,                                   // сколько дней истории хранит браслет
        sport: b[5] !== 0,                                    // режим тренировки
        hrvAllDay: [3, 4, 6, 7, 8].indexOf(b[8]) > -1,        // HRV за день/ночь в истории
        hrvOnDemand: b[8] === 7 || b[8] === 8                 // разовый замер HRV по команде
      } };
    }
    if (h === 0xA7 || h === 0xAD || h === 0xB8) return { type: 'functions', raw: raw };
    return { type: 'other', raw: raw };
  }

  /* Итог замера: медиана последней трети значений — к концу окна показания браслета устаиваются */
  function summarize(kind, values) {
    if (!values.length) return null;
    var v = values.slice(values.length > 6 ? values.length - Math.ceil(values.length / 3) : 0).sort(function (a, b) { return a - b; });
    var m = v.length % 2 ? v[(v.length - 1) / 2] : (v[v.length / 2 - 1] + v[v.length / 2]) / 2;
    return { kind: kind, value: Math.round(m), n: values.length, min: Math.min.apply(null, values), max: Math.max.apply(null, values) };
  }

  /* ---------------- Подключение ---------------- */
  var subs = [];
  var S = { status: 'idle', device: null, battery: null, steps: null, measuring: null, live: null, samples: [], hint: '', results: [], error: '', log: [], unsupported: {} };
  var dev = null, notifyCh = null, writeCh = null, authWait = null, timer = null, tick = null;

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
    note('←', ev.raw, ev.type);
    if (ev.type === 'auth' && authWait) { if (ev.ok) { S.device = Object.assign(S.device || {}, { number: ev.deviceNumber, firmware: ev.firmware, mac: ev.mac }); authWait.resolve(ev); } else authWait.reject(new Error('Браслет не принял PIN 0000 (код ' + ev.status + '). Отвяжите его от телефона в приложении GBand и попробуйте снова.')); authWait = null; }
    else if (ev.type === 'caps') { S.caps = ev.caps; if (!ev.caps.hrvOnDemand) S.unsupported.hrv = true; }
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

  function onGone() {
    clearTimeout(timer); clearInterval(tick);
    if (S.status !== 'idle') { S.status = 'idle'; S.measuring = null; S.hint = ''; S.error = S.error || 'Связь с браслетом потеряна. Подключите заново.'; emit(); }
    writeCh = null; notifyCh = null;
  }

  function connect() {
    if (!supported()) return Promise.reject(new Error('Этот браузер не поддерживает Bluetooth. Откройте кабинет в Chrome или Edge на компьютере или Android.'));
    S.error = ''; S.status = 'connecting'; emit();
    return root.navigator.bluetooth.requestDevice({ filters: [{ namePrefix: 'E500' }, { services: [SVC] }], optionalServices: [SVC] })
      .then(function (d) {
        dev = d; S.device = { name: d.name || 'E500', id: d.id }; S.unsupported = {}; S.caps = null;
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
        var p = new Promise(function (res, rej) { authWait = { resolve: res, reject: rej }; setTimeout(function () { if (authWait) { authWait.reject(new Error('Браслет не ответил на авторизацию. Возможно, он подключён к телефону — закройте GBand.')); authWait = null; } }, 8000); });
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
    var k = KINDS[kind]; if (!k) return Promise.reject(new Error('Неизвестный замер'));
    if (S.unsupported[kind]) return Promise.reject(new Error('Этот браслет не поддерживает замер ' + k.title));
    var dur = seconds || k.seconds;
    S.measuring = { kind: kind, started: Date.now(), seconds: dur }; S.samples = []; S.live = null; S.hint = 'Не двигайте рукой — идёт замер';
    emit();
    var start = kind === 'hr' ? CMD.hrStart() : kind === 'spo2' ? CMD.spo2Start() : CMD.hrvStart();
    return send(start, 'старт: ' + k.title).then(function () {
      return new Promise(function (resolve) {
        tick = setInterval(emit, 1000);
        timer = setTimeout(function () { resolve(finishMeasure()); }, dur * 1000);
        S.measuring.resolve = resolve;
        // E500 молча игнорирует разовый замер HRV (проверено 04.12.2026): нет ответа за 12 с — модель его не поддерживает
        setTimeout(function () {
          if (S.measuring && S.measuring.kind === kind && !S.measuring.replied) finishMeasure();
        }, Math.min(12, dur - 0.5) * 1000);
      });
    });
  }

  function finishMeasure() {
    if (!S.measuring) return null;
    clearTimeout(timer); clearInterval(tick);
    var kind = S.measuring.kind;
    var stop = kind === 'hr' ? CMD.hrStop() : kind === 'spo2' ? CMD.spo2Stop() : CMD.hrvStop();
    send(stop, 'стоп').catch(function () { /* браслет мог уже отключиться */ });
    var sum = summarize(kind, S.samples);
    var resolve = S.measuring.resolve, replied = S.measuring.replied;
    S.measuring = null; S.live = null;
    if (sum) { sum.t = Date.now(); sum.unit = KINDS[kind].unit; sum.title = KINDS[kind].title; S.results.unshift(sum); S.hint = ''; }
    else if (!replied) {
      S.unsupported[kind] = true;
      S.hint = 'Браслет не отвечает на замер ' + KINDS[kind].title + ' — эта модель его не поддерживает.' + (kind === 'hrv' ? ' HRV браслет считает сам ночью; чтение ночных данных — следующий шаг.' : '');
    }
    else if (!/не на руке|занят|заряда/.test(S.hint)) S.hint = 'Браслет не прислал значений. Проверьте, что он на руке, и повторите.';
    emit();
    if (resolve) resolve(sum);
    return sum;
  }

  function disconnect() {
    if (S.measuring) finishMeasure();
    try { if (dev && dev.gatt.connected) dev.gatt.disconnect(); } catch (e) { /* уже отключён */ }
    S.status = 'idle'; S.error = ''; emit();
  }

  root.ASPBand = {
    SVC: SVC, NOTIFY: NOTIFY, WRITE: WRITE, KINDS: KINDS, ALLOWED: ALLOWED,
    authPacket: authPacket, CMD: CMD, parse: parse, summarize: summarize, hex: hex,
    supported: supported, connect: connect, disconnect: disconnect, measure: measure, stop: finishMeasure, refresh: refresh,
    state: function () { return S; },
    on: function (f) { subs.push(f); return function () { subs = subs.filter(function (x) { return x !== f; }); }; }
  };
})(typeof window !== 'undefined' ? window : globalThis);
