/* Настройки на этом телефоне: показ примеров и напоминания. */
import { persisted } from './persisted';

export type Settings = { demo: boolean; morning: string | null; evening: boolean; goal: number; phoneSteps: boolean; lock: boolean };
export const settingsStore = persisted<Settings>('settings', { demo: false, morning: null, evening: false, goal: 8000, phoneSteps: false, lock: false });
export const updateSettings = (p: Partial<Settings>) => settingsStore.set({ ...settingsStore.get(), ...p });
/** Показывать примеры вместо своих данных — если включили в профиле. */
export const useDemo = () => settingsStore.use().demo;
