/* Итог ЭКГ от настоящего band.js: QT, QRS и отметка ритма должны дойти до экрана. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { flatEcg, rhythmText } from '../src/data/ecg.ts';

createRequire(import.meta.url)('../../band.js');

test('интервалы и отметка ритма поднимаются из ecg наверх', () => {
  const st = globalThis.ASPBand.importLab({
    device: {}, finished: '2026-12-28T07:15:00', ecg_result: { bpm: 73, qt_ms: 372, qrs_ms: 64, sdnn_ms: 73, rmssd_ms: 82, band_assessment: { rhythm: [{ code: 13, level: 2 }], stress: 30 } },
  });
  const raw = st.results.find((r) => r.kind === 'ecg');
  assert.equal(raw.qt, undefined, 'band.js кладёт QT внутрь ecg — если это изменилось, flatEcg не нужен');
  const r = flatEcg(raw);
  assert.deepEqual([r.t, r.value, r.qt, r.qrs, r.rmssd], [raw.t, 73, 372, 64, 82]);
  assert.equal(rhythmText(r.assessment), 'степень средняя');
  assert.deepEqual(flatEcg(r), r, 'повторно ничего не меняет');
});

test('без отметок предупреждения нет, из нескольких берём самую сильную', () => {
  assert.equal(rhythmText({ rhythm: [] }), null);
  assert.equal(rhythmText(undefined), null);
  assert.equal(rhythmText({ rhythm: [{ level: 1 }, { level: 3 }] }), 'степень выраженная');
});
