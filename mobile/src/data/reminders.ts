/* Напоминания ставит сам телефон — сервер для них не нужен. */
import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';
import { settingsStore, updateSettings } from './settings';

const MORNING = 'sportmed.morning', EVENING = 'sportmed.evening', CHANNEL = 'reminders';
export const MORNING_TIMES = ['06:00', '07:00', '08:00', '09:00'];

if (Platform.OS !== 'web') {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: false }),
  });
}

async function allowed() {
  if (Platform.OS === 'web') return false;
  if (Platform.OS === 'android') await Notifications.setNotificationChannelAsync(CHANNEL, { name: 'Напоминания', importance: AndroidImportance.DEFAULT });
  const now = await Notifications.getPermissionsAsync();
  return now.granted || (now.canAskAgain && (await Notifications.requestPermissionsAsync()).granted);
}
async function daily(identifier: string, title: string, body: string, time: string) {
  const [hour, minute] = time.split(':').map(Number);
  await Notifications.scheduleNotificationAsync({ identifier, content: { title, body }, trigger: { type: Notifications.SchedulableTriggerInputTypes.DAILY, hour, minute, channelId: CHANNEL } });
}

/** Возвращает false, если уведомления запрещены в настройках телефона. */
export async function setMorning(time: string | null): Promise<boolean> {
  if (time) {
    if (!(await allowed())) return false;
    await daily(MORNING, 'Утренний чек-ин', 'Минута на шесть вопросов — и готово', time);
  } else if (Platform.OS !== 'web') await Notifications.cancelScheduledNotificationAsync(MORNING);
  updateSettings({ morning: time });
  return true;
}
export async function setEvening(on: boolean): Promise<boolean> {
  if (on) {
    if (!(await allowed())) return false;
    await daily(EVENING, 'Наденьте браслет', 'Ночью он измерит пульс, HRV и температуру', '21:30');
  } else if (Platform.OS !== 'web') await Notifications.cancelScheduledNotificationAsync(EVENING);
  updateSettings({ evening: on });
  return true;
}
export async function clearReminders() {
  if (Platform.OS !== 'web') await Notifications.cancelAllScheduledNotificationsAsync();
  settingsStore.reset();
}
