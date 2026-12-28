/* Браслет E500 в приложении. Протокол — общий с веб-кабинетом (../band.js).
 * На телефоне band.js получает navigator.bluetooth поверх нативного Bluetooth (см. webBluetoothShim),
 * в вебе — настоящий Web Bluetooth из Chrome. */
import { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import { createWebBluetooth, type BleManagerLike, type NativeWebBluetooth } from './webBluetoothShim';
import type { ASPBandApi, BandState } from './types';

let native: NativeWebBluetooth | null = null;

function setup(): ASPBandApi {
  const g = globalThis as unknown as { navigator?: Record<string, unknown>; ASPBand?: ASPBandApi };
  if (Platform.OS !== 'web') {
    /* В Expo Go модуля Bluetooth нет — тогда приложение открывается без браслета (демо-данные),
       чтобы экраны можно было смотреть на телефоне без отдельной сборки. */
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { BleManager } = require('react-native-ble-plx') as { BleManager: new () => BleManagerLike };
      native = createWebBluetooth(new BleManager());
      if (!g.navigator) g.navigator = {};
      g.navigator.bluetooth = native;
    } catch {
      native = null;
    }
  }
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require('../../../band.js');
  if (!g.ASPBand) throw new Error('band.js не загрузился');
  return g.ASPBand;
}

export const Band: ASPBandApi = setup();
/** Поиск браслетов рядом — только на телефоне; в вебе Chrome сам показывает окно выбора. */
export const nativeBluetooth = native as NativeWebBluetooth | null;

/** Приложение без нативного Bluetooth (веб-просмотр, Expo Go): показываем данные-примеры.
 * В настоящей сборке примеров вместо замеров быть не должно. */
export const PREVIEW = !native;

/** Состояние браслета для экранов. band.js меняет объект на месте, поэтому храним снимок. */
export function useBand(): BandState {
  const [snap, setSnap] = useState<BandState>(() => ({ ...Band.state() }));
  useEffect(() => Band.on((st) => setSnap({ ...st })), []);
  return snap;
}
