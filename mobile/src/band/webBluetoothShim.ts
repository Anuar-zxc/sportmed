/* Мост «Web Bluetooth → react-native-ble-plx».
 *
 * Протокол браслета E500 живёт в ../band.js — том же файле, что работает в веб-кабинете
 * (Chrome, Web Bluetooth). Чтобы не переписывать его, приложение подставляет ему
 * navigator.bluetooth с тем же поведением, что у Chrome, но поверх нативного Bluetooth.
 *
 * band.js использует только это:
 *   navigator.bluetooth.requestDevice() → device { id, name, gatt, addEventListener('gattserverdisconnected') }
 *   device.gatt.connect() → server.getPrimaryService(uuid) → service.getCharacteristic(uuid)
 *   characteristic.startNotifications(), addEventListener('characteristicvaluechanged', e => e.target.value: DataView)
 *   characteristic.writeValueWithResponse(Uint8Array)
 *
 * Выбор браслета в Chrome делает системное окно; здесь — экран «Ищем браслет»: он сканирует
 * через scan(), пользователь выбирает браслет, choose() запоминает его, и requestDevice()
 * сразу отдаёт его band.js. */

export interface BleDeviceLike {
  id: string;
  name: string | null;
  localName?: string | null;
  rssi: number | null;
  discoverAllServicesAndCharacteristics(): Promise<BleDeviceLike>;
  cancelConnection(): Promise<unknown>;
}
export interface BleCharacteristicLike { value: string | null }
export interface BleSubscription { remove(): void }
export interface BleManagerLike {
  startDeviceScan(uuids: string[] | null, options: object | null, listener: (error: Error | null, device: BleDeviceLike | null) => void): unknown;
  stopDeviceScan(): unknown;
  connectToDevice(id: string, options?: object): Promise<BleDeviceLike>;
  isDeviceConnected(id: string): Promise<boolean>;
  cancelDeviceConnection(id: string): Promise<unknown>;
  onDeviceDisconnected(id: string, listener: (error: Error | null, device: BleDeviceLike | null) => void): BleSubscription;
  monitorCharacteristicForDevice(id: string, service: string, characteristic: string, listener: (error: Error | null, ch: BleCharacteristicLike | null) => void): BleSubscription;
  writeCharacteristicWithResponseForDevice(id: string, service: string, characteristic: string, base64: string): Promise<unknown>;
}

/* base64 без зависимостей: ble-plx передаёт значения характеристик в base64. */
const ABC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
export function toBase64(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i], b = bytes[i + 1], c = bytes[i + 2];
    const n = (a << 16) | ((b ?? 0) << 8) | (c ?? 0);
    out += ABC[(n >> 18) & 63] + ABC[(n >> 12) & 63] + (b === undefined ? '=' : ABC[(n >> 6) & 63]) + (c === undefined ? '=' : ABC[n & 63]);
  }
  return out;
}
export function fromBase64(s: string): Uint8Array {
  const clean = s.replace(/[^A-Za-z0-9+/]/g, '');
  const out: number[] = [];
  for (let i = 0; i < clean.length; i += 4) {
    const n = (ABC.indexOf(clean[i]) << 18) | (ABC.indexOf(clean[i + 1]) << 12) | ((ABC.indexOf(clean[i + 2]) & 63) << 6) | (ABC.indexOf(clean[i + 3]) & 63);
    out.push((n >> 16) & 255);
    if (clean[i + 2] !== undefined) out.push((n >> 8) & 255);
    if (clean[i + 3] !== undefined) out.push(n & 255);
  }
  return new Uint8Array(out);
}

type Listener = (e: { type: string; target: unknown }) => void;
class Emitter {
  private ls: Record<string, Listener[]> = {};
  addEventListener(type: string, fn: Listener) { (this.ls[type] = this.ls[type] || []).push(fn); }
  removeEventListener(type: string, fn: Listener) { this.ls[type] = (this.ls[type] || []).filter((f) => f !== fn); }
  dispatch(type: string, target: unknown) { (this.ls[type] || []).slice().forEach((f) => { try { f({ type, target }); } catch { /* ошибка подписчика не роняет Bluetooth */ } }); }
}

/* Поля объявлены явно, без «constructor(private …)»: так файл запускается и в Node для тестов. */
class Characteristic extends Emitter {
  value: DataView | null = null;
  private sub: BleSubscription | null = null;
  private m: BleManagerLike;
  private deviceId: string;
  private svc: string;
  readonly uuid: string;
  constructor(m: BleManagerLike, deviceId: string, svc: string, uuid: string) { super(); this.m = m; this.deviceId = deviceId; this.svc = svc; this.uuid = uuid; }
  startNotifications() {
    this.sub?.remove();
    this.sub = this.m.monitorCharacteristicForDevice(this.deviceId, this.svc, this.uuid, (err, ch) => {
      if (err || !ch?.value) return;
      const b = fromBase64(ch.value);
      this.value = new DataView(b.buffer, b.byteOffset, b.byteLength);
      this.dispatch('characteristicvaluechanged', this);
    });
    return Promise.resolve(this);
  }
  stopNotifications() { this.sub?.remove(); this.sub = null; return Promise.resolve(this); }
  writeValueWithResponse(data: Uint8Array) { return this.m.writeCharacteristicWithResponseForDevice(this.deviceId, this.svc, this.uuid, toBase64(data)).then(() => undefined); }
  writeValue(data: Uint8Array) { return this.writeValueWithResponse(data); }
}

class Device extends Emitter {
  private disc: BleSubscription | null = null;
  private m: BleManagerLike;
  readonly id: string;
  readonly name: string;
  readonly gatt: {
    connected: boolean;
    connect: () => Promise<{ getPrimaryService: (uuid: string) => Promise<{ getCharacteristic: (c: string) => Promise<Characteristic> }> }>;
    disconnect: () => void;
  };
  constructor(m: BleManagerLike, id: string, name: string) {
    super();
    this.m = m; this.id = id; this.name = name;
    const gatt = {
      connected: false,
      connect: async () => {
        await this.m.connectToDevice(this.id, { timeout: 15000 }).then((d) => d.discoverAllServicesAndCharacteristics());
        gatt.connected = true;
        this.disc?.remove();
        this.disc = this.m.onDeviceDisconnected(this.id, () => { gatt.connected = false; this.disc?.remove(); this.dispatch('gattserverdisconnected', this); });
        return {
          getPrimaryService: async (svc: string) => ({
            getCharacteristic: async (uuid: string) => new Characteristic(this.m, this.id, svc, uuid),
          }),
        };
      },
      disconnect: () => { this.m.cancelDeviceConnection(this.id).catch(() => undefined); },
    };
    this.gatt = gatt;
  }
}

export interface FoundBand { id: string; name: string; rssi: number | null }

export function createWebBluetooth(m: BleManagerLike) {
  let chosen: FoundBand | null = null;
  const seen = new Map<string, FoundBand>();
  return {
    /** Ищет браслеты рядом. Имя E500 или SINO — так браслеты рекламируют себя. */
    scan(onChange: (list: FoundBand[]) => void, onError?: (e: Error) => void) {
      seen.clear();
      m.startDeviceScan(null, { allowDuplicates: false }, (err, d) => {
        if (err) { onError?.(err); return; }
        const name = d?.name || d?.localName || '';
        if (!d || !/^(E500|SINO)/i.test(name)) return;
        seen.set(d.id, { id: d.id, name, rssi: d.rssi });
        onChange([...seen.values()].sort((a, b) => (b.rssi ?? -999) - (a.rssi ?? -999)));
      });
      return () => { m.stopDeviceScan(); };
    },
    choose(b: FoundBand) { chosen = b; },
    requestDevice(): Promise<Device> {
      m.stopDeviceScan();
      if (!chosen) return Promise.reject(Object.assign(new Error('Браслет не выбран'), { name: 'NotFoundError' }));
      return Promise.resolve(new Device(m, chosen.id, chosen.name));
    },
    getAvailability: () => Promise.resolve(true),
  };
}
export type NativeWebBluetooth = ReturnType<typeof createWebBluetooth>;
