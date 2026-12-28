/* «Скачать мои данные» и «Удалить аккаунт и данные». Пока нет сервера, все данные лежат
 * на телефоне под ключами sportmed.* — их и отдаём или стираем. */
import { Share } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Band } from '@/band';
import { forgetBand } from '@/band/auto';
import { PREFIX, resetAll } from './persisted';
import { clearReminders } from './reminders';
import { clearSession } from './session';

const myKeys = async () => (await AsyncStorage.getAllKeys()).filter((k) => k.startsWith(PREFIX));

export async function exportMyData() {
  const rows = await AsyncStorage.multiGet(await myKeys());
  const stored = Object.fromEntries(rows.map(([k, v]) => {
    try { return [k.slice(PREFIX.length), v ? JSON.parse(v) : null]; } catch { return [k.slice(PREFIX.length), v]; }
  }));
  const st = Band.state();
  const data = { app: 'SportMed', exportedAt: new Date().toISOString(), ...stored, band: { device: st.device, results: st.results, history: st.history } };
  await Share.share({ title: 'Мои данные SportMed', message: JSON.stringify(data, null, 2) });
}

export async function deleteMyData() {
  forgetBand();
  const st = Band.state();
  st.results = []; st.history = null;
  await clearReminders();
  resetAll();
  clearSession();
  await AsyncStorage.multiRemove(await myKeys());
}
