/* Прогнозы и статусы, как их считает браузер: models.js + model.js + data.js и checkinStatus из app.js. */
const fs = require('fs'), path = require('path');
const read = f => fs.readFileSync(path.join(process.argv[2], f), 'utf8');
globalThis.window = globalThis;
for (const f of ['models.js', 'model.js', 'data.js']) (0, eval)(read(f));
const checkinStatus = (0, eval)('(' + /function checkinStatus\(c\) \{[\s\S]*?\n {2}\}/.exec(read('app.js'))[0] + ')');
const flip = v => (v == null ? null : 6 - v);   // в записях 5 — хорошо, в чек-ине — плохо
const input = JSON.parse(fs.readFileSync(0, 'utf8'));
const model = globalThis.ASPData.build({
  today: new Date(input.today + 'T12:00:00'),
  pilot: { athletes: Object.keys(input.records).map(id => ({ id, name: id })), records: input.records },
});
const out = {};
for (const a of model.athletes) {
  out[a.id] = {};
  for (const d of a.days) {
    if (!d.well) continue;
    const parts = ['mood', 'stress', 'sleep_quality'].map(k => d.well[k]).filter(v => v != null);
    out[a.id][model.isoOf(d.date)] = {
      status: checkinStatus({ stress: flip(d.well.stress), mood: d.well.mood, readiness: d.well.readiness, fatigue: flip(d.well.fatigue) }),
      mental: parts.length ? Math.round(parts.reduce((x, y) => x + y, 0) / parts.length / 5 * 100) : null,
      fc: d.fc && { v: d.fc.value, lo: d.fc.lo, hi: d.fc.hi, p: d.fc.pLow, g: d.fc.groups.map(g => [g.name, g.v]) },
    };
  }
}
process.stdout.write(JSON.stringify(out));
