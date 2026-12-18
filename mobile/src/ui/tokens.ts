/* Токены дизайна — из Figma «SportMed», Компоненты v4 (выгрузка 19.12.2026).
 * Светлая палитра взята из макета как есть. Тёмной в Figma нет — она собрана по тем же
 * правилам: те же градиенты показателей, тёмный фон, «стекло» из белого 6 %, а всё, что
 * в светлой теме чёрное и залитое (главная кнопка, активная вкладка, выбранный ответ),
 * в тёмной становится светлым. Если в Figma что-то поменяли — правим здесь, не в экранах. */
import { Platform, type TextStyle } from 'react-native';

export type Palette = {
  scheme: 'light' | 'dark';
  bg: string; // фон экранов
  ink: string; // основной текст
  muted: string; // вторичный текст
  glass: string; // «стеклянные» карточки
  glassStroke: string;
  shadowCard: string;
  shadowLift: string;
  inv: string; // «инверсные» элементы: главная кнопка, активная вкладка, выбранный ответ
  onInv: string; // текст и иконки на них
  track: string; // неактивные полоски прогресса, выключенный тумблер
  knobOn: string;
  knobOff: string;
  chip: string;
  attention: string; // плашка «выше нормы»
  onAttention: string;
  divider: string;
  inkSoft: string;
  tabBar: string;
  heart: string;
};

export const LIGHT: Palette = {
  scheme: 'light',
  bg: '#F4F3F1',
  ink: '#121316',
  muted: '#5F626A',
  glass: 'rgba(255,255,255,0.72)',
  glassStroke: 'rgba(255,255,255,0.9)',
  shadowCard: '0px 12px 32px 0px rgba(18,20,26,0.08)',
  shadowLift: '0px 18px 40px -8px rgba(18,20,26,0.16)',
  inv: '#121316',
  onInv: '#FFFFFF',
  track: 'rgba(18,19,22,0.12)',
  knobOn: '#FFFFFF',
  knobOff: '#FFFFFF',
  chip: 'rgba(18,19,22,0.06)',
  attention: '#FFFFFF',
  onAttention: '#121316',
  divider: 'rgba(18,19,22,0.07)',
  inkSoft: 'rgba(18,19,22,0.3)',
  tabBar: 'rgba(255,255,255,0.9)',
  heart: '#D9314A',
};

export const DARK: Palette = {
  scheme: 'dark',
  bg: '#0E0F12',
  ink: '#F4F3F1',
  muted: '#9A9DA6',
  glass: 'rgba(255,255,255,0.06)',
  glassStroke: 'rgba(255,255,255,0.08)',
  shadowCard: '0px 12px 32px 0px rgba(0,0,0,0.35)',
  shadowLift: '0px 18px 40px -8px rgba(0,0,0,0.55)',
  inv: '#F4F3F1',
  onInv: '#121316',
  track: 'rgba(255,255,255,0.16)',
  knobOn: '#121316',
  knobOff: '#C9CAD0',
  chip: 'rgba(255,255,255,0.08)',
  attention: '#F4F3F1',
  onAttention: '#121316',
  divider: 'rgba(255,255,255,0.08)',
  inkSoft: 'rgba(255,255,255,0.3)',
  tabBar: 'rgba(28,29,34,0.92)',
  heart: '#FF5C73',
};

/* Поверх градиентов цвета одинаковые в обеих темах. */
export const ON_GRADIENT = { text: '#FFFFFF', fill: 'rgba(255,255,255,0.24)', strong: 'rgba(255,255,255,0.35)' } as const;

export const R = { tile: 14, small: 16, card: 22, mid: 26, big: 28, hero: 40, pill: 999 } as const;

/* Цвета показателей: тёмный край, светлый край и блик. Слои и их углы одинаковые у всех карточек. */
export const METRIC = {
  readiness: { from: '#1F35C8', to: '#49E0BE', glow: '#E6FF9E' },
  pulse: { from: '#6B1D5E', to: '#FF8C6B', glow: '#FFD9A8' },
  hrv: { from: '#2A2DB5', to: '#CDB6FF', glow: '#F2E9FF' },
  sleep: { from: '#141A52', to: '#7FA3FF', glow: '#FFC9E6' },
  spo2: { from: '#0B5E86', to: '#86EFD6', glow: '#F1FFC4' },
  temp: { from: '#E8466A', to: '#FFC266', glow: '#FFF0BF' },
  steps: { from: '#11977F', to: '#E3EE5E', glow: '#FFFFFF' },
  ecg: { from: '#3A2FD0', to: '#FF8A8A', glow: '#FFD1E3' },
} as const;
export type MetricKey = keyof typeof METRIC;

/* Шрифты. В макете SF Pro (системный на iPhone) и Unbounded для цифр.
 * На Android и в вебе SF Pro нет и его нельзя встраивать — берём Inter, он ближе всего. */
const sf = (weight: '400' | '500' | '600'): TextStyle =>
  Platform.OS === 'ios'
    ? { fontFamily: 'System', fontWeight: weight }
    : { fontFamily: weight === '400' ? 'Inter_400Regular' : weight === '500' ? 'Inter_500Medium' : 'Inter_600SemiBold' };
const ls = (size: number, pct: number) => (size * pct) / 100;

/* Начертания без цвета: цвет даёт тема (см. Txt). tone — какой цвет по умолчанию. */
export const T = {
  title: { ...sf('600'), fontSize: 34, lineHeight: 40, letterSpacing: ls(34, -2) },
  h2: { ...sf('600'), fontSize: 24, lineHeight: 30, letterSpacing: ls(24, -1) },
  body: { ...sf('500'), fontSize: 17, lineHeight: 22 },
  label: { ...sf('600'), fontSize: 16, lineHeight: 20 },
  text: { ...sf('400'), fontSize: 16, lineHeight: 22 },
  small: { ...sf('500'), fontSize: 15, lineHeight: 18 },
  caption: { ...sf('500'), fontSize: 13, lineHeight: 18 },
  num88: { fontFamily: 'Unbounded_300Light', fontSize: 88, lineHeight: 92, letterSpacing: ls(88, -4) },
  num56: { fontFamily: 'Unbounded_300Light', fontSize: 56, lineHeight: 60, letterSpacing: ls(56, -3) },
  num36: { fontFamily: 'Unbounded_300Light', fontSize: 36, lineHeight: 40, letterSpacing: ls(36, -3) },
  num30: { fontFamily: 'Unbounded_300Light', fontSize: 30, lineHeight: 34, letterSpacing: ls(30, -3) },
  num22: { fontFamily: 'Unbounded_400Regular', fontSize: 22, lineHeight: 26, letterSpacing: ls(22, -2) },
} satisfies Record<string, TextStyle>;
export type TextVariant = keyof typeof T;
export const TONE: Record<TextVariant, 'ink' | 'muted' | 'white'> = {
  title: 'ink', h2: 'ink', body: 'ink', label: 'ink', text: 'muted', small: 'ink', caption: 'muted',
  num88: 'white', num56: 'ink', num36: 'white', num30: 'white', num22: 'ink',
};

export const SCREEN_PAD = 24;
