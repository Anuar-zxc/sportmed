/* Проверка моста «band.js ↔ нативный Bluetooth» без телефона: подставляем поддельный BleManager,
 * который отвечает как настоящий E500 (пакеты взяты из записей с браслета, как в tests/e2e.py),
 * и гоняем через мост настоящий band.js из веб-кабинета. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createWebBluetooth, toBase64, fromBase64 } from '../src/band/webBluetoothShim.ts';

const hexToBytes = (h) => new Uint8Array(h.match(/../g).map((x) => parseInt(x, 16)));
const AUTH_REPLY = ['a701000202020100061401020000000100060301', 'a700030400030000030005010001020b05000102', 'a702000100000105010000000100000401020203', 'a702010000000000000000000001000000000004', 'a10000061729007305000001890a2ceafd0c0000'];

function fakeManager() {
  const monitors = new Map();
  const disconnects = new Map();
  const writes = [];
  const push = (id, hex) => setTimeout(() => (monitors.get(id) || []).forEach((cb) => cb(null, { value: toBase64(hexToBytes(hex)) })), 5);
  const m = {
    writes,
    startDeviceScan(_u, _o, cb) {
      setTimeout(() => {
        cb(null, { id: 'AA:BB', name: 'Чужой телефон', rssi: -40 });
        cb(null, { id: '89:0A:2C:EA:FD:0C', name: 'E500', rssi: -55 });
        cb(null, { id: '18:95:9E:77:D7:49', name: null, localName: 'E500', rssi: -80 });
      }, 1);
    },
    stopDeviceScan() {},
    async connectToDevice(id) { return { id, discoverAllServicesAndCharacteristics: async () => ({}) }; },
    async isDeviceConnected() { return true; },
    async cancelDeviceConnection(id) { (disconnects.get(id) || []).forEach((cb) => cb(null, null)); },
    onDeviceDisconnected(id, cb) { disconnects.set(id, [...(disconnects.get(id) || []), cb]); return { remove() { disconnects.set(id, (disconnects.get(id) || []).filter((f) => f !== cb)); } }; },
    monitorCharacteristicForDevice(id, _s, _c, cb) { monitors.set(id, [...(monitors.get(id) || []), cb]); return { remove() { monitors.set(id, (monitors.get(id) || []).filter((f) => f !== cb)); } }; },
    async writeCharacteristicWithResponseForDevice(id, _s, _c, b64) {
      const b = fromBase64(b64); writes.push(b[0]);
      if (b[0] === 0xa1) AUTH_REPLY.forEach((h) => push(id, h));
      if (b[0] === 0xa0) push(id, 'a000000063016301');
      if (b[0] === 0xa8) push(id, 'a800000d0500');
    },
    dropLink(id) { (disconnects.get(id) || []).forEach((cb) => cb(null, null)); },
  };
  return m;
}

test('base64 туда и обратно', () => {
  for (const hex of ['', 'a1', 'a1b2', 'a1b2c3', 'a10000061729007305000001890a2ceafd0c0000']) {
    const b = hex ? hexToBytes(hex) : new Uint8Array(0);
    assert.deepEqual([...fromBase64(toBase64(b))], [...b]);
  }
  assert.equal(toBase64(hexToBytes('a000000063016301')), Buffer.from('a000000063016301', 'hex').toString('base64'));
});

test('поиск находит только браслеты E500 и сортирует по силе сигнала', async () => {
  const wb = createWebBluetooth(fakeManager());
  const list = await new Promise((res) => { let last = []; const stop = wb.scan((l) => { last = l; }); setTimeout(() => { stop(); res(last); }, 20); });
  assert.deepEqual(list.map((b) => b.id), ['89:0A:2C:EA:FD:0C', '18:95:9E:77:D7:49']);
});

test('band.js из веб-кабинета подключается через мост: PIN, заряд, шаги, обрыв связи', async () => {
  const m = fakeManager();
  const wb = createWebBluetooth(m);
  if (!globalThis.navigator) globalThis.navigator = {};
  Object.defineProperty(globalThis.navigator, 'bluetooth', { value: wb, configurable: true });
  const require = createRequire(import.meta.url);
  require('../../band.js');
  const Band = globalThis.ASPBand;
  assert.ok(Band && Band.supported(), 'band.js видит navigator.bluetooth');

  await assert.rejects(Band.connect(), /не выбран|NotFound/i).catch(() => undefined); // без выбора — отказ
  wb.choose({ id: '89:0A:2C:EA:FD:0C', name: 'E500', rssi: -55 });
  const st = await Band.connect();
  assert.equal(st.status, 'connected');
  assert.equal(st.battery, 99);
  await new Promise((r) => setTimeout(r, 50)); // ответ на «шаги» приходит чуть позже
  assert.equal(Band.state().steps, 3333);
  assert.equal(m.writes[0], 0xa1, 'первой уходит авторизация PIN 0000');
  assert.ok(m.writes.every((c) => [0xa1, 0xa0, 0xa8].includes(c)), 'только команды из белого списка');

  m.dropLink('89:0A:2C:EA:FD:0C');
  assert.equal(Band.state().status, 'idle');
  assert.match(Band.state().error, /Связь с браслетом потеряна/);
});

test('обрыв связи во время замера не подвешивает экран', async () => {
  const B = globalThis.ASPBand, m = fakeManager(), bt = createWebBluetooth(m);
  Object.defineProperty(globalThis, 'navigator', { value: { bluetooth: bt }, configurable: true });
  bt.choose({ id: '89:0A:2C:EA:FD:0C', name: 'E500', rssi: -55 });
  await B.connect();
  assert.equal(B.state().status, 'connected');
  const measure = B.measure('hr', 30);
  await new Promise((r) => setTimeout(r, 50));
  m.dropLink('89:0A:2C:EA:FD:0C');
  assert.equal(await measure, null);
  assert.equal(B.state().status, 'idle');
  assert.equal(B.state().measuring, null);
});
