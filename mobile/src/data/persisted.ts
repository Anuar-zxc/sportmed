/* Маленькое хранилище: значение в памяти + копия на телефоне (AsyncStorage). */
import { useSyncExternalStore } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';

export const PREFIX = 'sportmed.';

const resets: (() => void)[] = [];
/** Стирает из памяти всё, что хранит приложение (копии на телефоне удаляет deleteMyData). */
export const resetAll = () => resets.forEach((f) => f());

export function persisted<S extends object>(name: string, initial: S) {
  const key = PREFIX + name;
  let state = initial;
  let touched = false; // изменили раньше, чем прочитали с диска, — диск не должен затереть новое
  const subs = new Set<() => void>();
  const emit = () => subs.forEach((f) => f());
  const get = () => state;
  const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };

  /** Прочитано с телефона (или читать нечего). */
  const ready: Promise<void> = AsyncStorage.getItem(key)
    .then((raw) => { if (raw && !touched) { state = { ...initial, ...JSON.parse(raw) }; emit(); } })
    .catch(() => undefined);

  const reset = () => { touched = true; state = initial; emit(); };
  resets.push(reset);
  return {
    get,
    ready,
    set(next: S) { touched = true; state = next; emit(); AsyncStorage.setItem(key, JSON.stringify(next)).catch(() => undefined); },
    reset,
    use: () => useSyncExternalStore(subscribe, get, get),
  };
}
