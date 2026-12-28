/* Приложение считает показатели кодом сайта: models.js + model.js + data.js, данные — ответ /app/…/state как есть.
   Вход: [{state, today}], выход: по каждому спортсмену то, что показывают экраны. Пример из backend/APP.md. */
const fs = require('fs'), path = require('path');
globalThis.window = globalThis;
for (const f of ['models.js', 'model.js', 'data.js']) (0, eval)(fs.readFileSync(path.join(process.argv[2], f), 'utf8'));
const D = globalThis.ASPData;
const out = JSON.parse(fs.readFileSync(0, 'utf8')).map(({ state, today }) => {
  const model = D.build({ today: new Date(today + 'T12:00:00'), pilot: state });
  return Object.fromEntries(model.athletes.map(a => {
    const s = D.snapshot(a, 0);
    return [a.id, {
      name: a.short, readiness: s.readiness, status: s.status, signal: s.signal, flags: s.flags.map(f => f.t),
      kinds: s.flags.map(f => f.k), risk: s.rr, tomorrow: s.fc ? s.fc.value : null, pulse: s.rhr,
      ecg: a.days.filter(d => d.band && d.band.ecg).length,
    }];
  }));
});
process.stdout.write(JSON.stringify(out));
