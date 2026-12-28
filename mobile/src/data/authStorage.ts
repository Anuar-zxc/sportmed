/* Где лежит вход: Keychain на iPhone, Keystore на Android. Ключи не покидают этот телефон и не попадают в копии.
 * Здесь же — криптография, которой нет в React Native: без неё вход через Google был бы слабее защищён. */
import { Platform } from 'react-native';
import * as Crypto from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';

const g = globalThis as unknown as { crypto?: { getRandomValues?: unknown; subtle?: { digest?: unknown } } };
if (Platform.OS !== 'web' && !(g.crypto?.getRandomValues && g.crypto.subtle?.digest)) {
  Object.defineProperty(globalThis, 'crypto', { configurable: true, value: {
    getRandomValues: Crypto.getRandomValues,
    randomUUID: Crypto.randomUUID,
    subtle: { digest: (_: unknown, data: BufferSource) => Crypto.digest(Crypto.CryptoDigestAlgorithm.SHA256, data) },
  } });
}

const OPT: SecureStore.SecureStoreOptions = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY };
const PART = 900; // хранилище рассчитано на значения до 2 КБ, а вход бывает длиннее — режем на части
const name = (key: string, i?: number) => `sportmed.auth.${key.replace(/[^\w.-]/g, '_')}${i == null ? '' : '.' + i}`;
const memory = new Map<string, string>(); // веб-просмотр: до перезагрузки страницы

async function remove(key: string) {
  const n = Number(await SecureStore.getItemAsync(name(key), OPT)) || 0;
  await SecureStore.deleteItemAsync(name(key), OPT);
  for (let i = 0; i < n; i++) await SecureStore.deleteItemAsync(name(key, i), OPT);
}

export const authStorage = Platform.OS === 'web'
  ? {
    getItem: async (k: string) => memory.get(k) ?? null,
    setItem: async (k: string, v: string) => { memory.set(k, v); },
    removeItem: async (k: string) => { memory.delete(k); },
  }
  : {
    async getItem(key: string): Promise<string | null> {
      const n = Number(await SecureStore.getItemAsync(name(key), OPT)) || 0;
      if (!n) return null;
      const parts = await Promise.all(Array.from({ length: n }, (_, i) => SecureStore.getItemAsync(name(key, i), OPT)));
      return parts.some((p) => p == null) ? null : parts.join('');
    },
    async setItem(key: string, value: string) {
      const old = Number(await SecureStore.getItemAsync(name(key), OPT)) || 0;
      const n = Math.ceil(value.length / PART);
      for (let i = 0; i < n; i++) await SecureStore.setItemAsync(name(key, i), value.slice(i * PART, (i + 1) * PART), OPT);
      await SecureStore.setItemAsync(name(key), String(n), OPT);
      for (let i = n; i < old; i++) await SecureStore.deleteItemAsync(name(key, i), OPT);
    },
    removeItem: remove,
  };
