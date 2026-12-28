/* Решение на день: его принимает врач или тренер, видит спортсмен. Хранит и проверяет сервер: решение врача
 * тренер изменить не может. Личные заметки врача и тренера — только на этом телефоне, в защищённом хранилище. */
import type { Verdict } from './server';
import { authStorage } from './authStorage';
import { persisted } from './persisted';

type Option = { key: Verdict; title: string; sub: string };
export const COACH_OPTIONS: Option[] = [
  { key: 'ok', title: 'Допущен', sub: 'По плану' },
  { key: 'light', title: 'Снизить нагрузку', sub: 'Без прыжков и спринтов' },
  { key: 'rest', title: 'Отдых', sub: 'Без тренировки' },
  { key: 'doctor', title: 'К врачу', sub: 'Показать врачу до тренировки' },
];
export const DOCTOR_OPTIONS: Option[] = [
  { key: 'ok', title: 'Допущен', sub: 'Тренировка в полном объёме' },
  { key: 'light', title: 'Снизить нагрузку', sub: 'Напишите, чего избегать' },
  { key: 'rest', title: 'Отдых', sub: 'Сегодня без тренировки' },
  { key: 'doctor', title: 'Нужен осмотр', sub: 'До осмотра не тренироваться' },
];
export const verdictTitle = (v: Verdict, byDoctor: boolean) => (byDoctor ? DOCTOR_OPTIONS : COACH_OPTIONS).find((o) => o.key === v)?.title ?? '';

export const notesStore = persisted<Record<string, { text: string; at: number }>>('notes', {}, authStorage);
export const saveNote = (role: string, id: string, text: string) => notesStore.set({ ...notesStore.get(), [`${role}:${id}`]: { text: text.trim(), at: Date.now() } });
