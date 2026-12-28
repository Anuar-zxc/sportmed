/* Состояния ЭКГ (экраны B6.1–B6.5) — по подсказкам, которые присылает band.js. */
import type { EcgSummary, RawEcg } from '@/band/types';
import type { IconName } from '@/ui/icons';

export type EcgProblem = 'nocontact' | 'busy' | 'charging' | 'lowbattery' | 'notworn' | 'offline';
export const ECG_PROBLEMS: Record<EcgProblem, { icon: IconName; title: string; hint: string; action: string }> = {
  nocontact: { icon: 'hand', title: 'Нет контакта', hint: 'Прижмите палец к металлу браслета', action: 'Повторить' },
  busy: { icon: 'lock', title: 'Браслет занят', hint: 'Закройте приложение производителя', action: 'Повторить' },
  charging: { icon: 'plug', title: 'На зарядке', hint: 'Снимите браслет с зарядки', action: 'Повторить' },
  lowbattery: { icon: 'battery', title: 'Мало заряда', hint: 'Зарядите браслет и повторите', action: 'Понятно' },
  notworn: { icon: 'band', title: 'Не на руке', hint: 'Наденьте браслет плотнее', action: 'Повторить' },
  offline: { icon: 'bluetooth', title: 'Нет браслета', hint: 'Подключите браслет, чтобы снять ЭКГ', action: 'Подключить браслет' },
};

/** Подсказка band.js → состояние экрана. */
export function problemFromHint(hint: string): EcgProblem | null {
  if (/Коснитесь пальцем/.test(hint)) return 'nocontact';
  if (/занят/.test(hint)) return 'busy';
  if (/на зарядке/.test(hint)) return 'charging';
  if (/Мало заряда/.test(hint)) return 'lowbattery';
  if (/не на руке/i.test(hint)) return 'notworn';
  return null;
}

/** QT, QRS и отметки ритма у band.js лежат внутри ecg — поднимаем их наверх. Уже разложенный замер не меняется. */
export function flatEcg(r: RawEcg | EcgSummary): EcgSummary {
  const { ecg, ...rest } = r as RawEcg;
  return { ...ecg, ...rest };
}

const LEVEL: Record<number, string> = { 1: 'лёгкая', 2: 'средняя', 3: 'выраженная' };
/** «степень лёгкая» по самой сильной отметке ритма; null — браслет ничего не отметил. */
export function rhythmText(a?: { rhythm?: { level: number }[] } | null): string | null {
  const top = Math.max(0, ...(a?.rhythm ?? []).map((r) => r.level));
  return top ? `степень ${LEVEL[top] ?? LEVEL[3]}` : null;
}
