/* Защита входа: Face ID, отпечаток или код-пароль телефона. Приложение не хранит ни лица, ни кода —
 * проверяет сам телефон. */
import { useSyncExternalStore } from 'react';
import * as LocalAuthentication from 'expo-local-authentication';
import { updateSettings } from './settings';

/* Открыто ли сейчас. При каждом запуске — нет, пока телефон не узнает владельца. */
let open = false;
const subs = new Set<() => void>();
export function setOpen(v: boolean) { open = v; subs.forEach((f) => f()); }
export const useOpen = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => open, () => open);

export async function lockAvailable(): Promise<boolean> {
  try { return (await LocalAuthentication.getEnrolledLevelAsync()) !== LocalAuthentication.SecurityLevel.NONE; } catch { return false; }
}
export async function unlock(message = 'Войдите в SportMed'): Promise<boolean> {
  try { return (await LocalAuthentication.authenticateAsync({ promptMessage: message, cancelLabel: 'Отмена' })).success; } catch { return false; }
}
/** Включает или выключает защиту; и то и другое — только после проверки. */
export async function setLock(on: boolean): Promise<boolean> {
  if (on && !(await lockAvailable())) return false;
  if (!(await unlock(on ? 'Включить защиту входа' : 'Выключить защиту входа'))) return false;
  setOpen(true); // человек только что подтвердил себя
  updateSettings({ lock: on });
  return true;
}
