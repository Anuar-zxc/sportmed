/* Свой браслет подключается сам: при открытии приложения и когда он снова рядом. */
import { useEffect } from 'react';
import { AppState } from 'react-native';
import { Band, nativeBluetooth } from './index';
import { persisted } from '@/data/persisted';
import type { FoundBand } from './webBluetoothShim';

type Mine = { id: string | null; name: string };
export const myBand = persisted<Mine>('myband', { id: null, name: '' });
export const rememberBand = (b: FoundBand) => myBand.set({ id: b.id, name: b.name });
export function forgetBand() { myBand.set({ id: null, name: '' }); Band.disconnect(); }

const HISTORY_EVERY = 30 * 60000, REFRESH_EVERY = 3 * 60000;
const idle = () => { const s = Band.state(); return s.status === 'connected' && !s.measuring && s.history?.status !== 'reading'; };
let historyAt = 0;

/** Подключает запомненный браслет и забирает историю. true — получилось. */
export async function connectMine(): Promise<boolean> {
  const { id, name } = myBand.get();
  if (!nativeBluetooth || !id) return false;
  if (Band.state().status === 'idle') {
    nativeBluetooth.choose({ id, name, rssi: null });
    await Band.connect();
  }
  if (Band.state().status !== 'connected') return false;
  if (idle() && Date.now() - historyAt > HISTORY_EVERY) {
    await Band.readHistory();
    historyAt = Date.now();
  }
  return true;
}

export function useAutoBand(on: boolean) {
  const id = myBand.use().id;
  useEffect(() => {
    if (!on || !id || !nativeBluetooth) return;
    let refreshed = 0;
    const go = () => {
      if (AppState.currentState !== 'active') return;
      if (idle() && Date.now() - refreshed > REFRESH_EVERY) { refreshed = Date.now(); Band.refresh().catch(() => undefined); }
      connectMine().catch(() => undefined); // нет рядом — попробуем в следующий раз
    };
    go();
    const t = setInterval(go, 60000), sub = AppState.addEventListener('change', go);
    return () => { clearInterval(t); sub.remove(); };
  }, [on, id]);
}
