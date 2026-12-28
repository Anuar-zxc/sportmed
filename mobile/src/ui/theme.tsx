/* Тема: «Как в системе» (по умолчанию), «Светлая» или «Тёмная». Выбор хранится на телефоне. */
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Appearance, Platform, useColorScheme } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { DARK, LIGHT, type Palette } from './tokens';

export type ThemePref = 'system' | 'light' | 'dark';
const KEY = 'sportmed.theme';

type Ctx = { palette: Palette; pref: ThemePref; setPref: (p: ThemePref) => void };
const ThemeCtx = createContext<Ctx>({ palette: LIGHT, pref: 'system', setPref: () => undefined });

export function ThemeProvider({ children, initial }: { children: ReactNode; initial?: ThemePref }) {
  const system = useColorScheme();
  const [pref, setPrefState] = useState<ThemePref>(initial ?? 'system');
  useEffect(() => {
    if (initial) return;
    AsyncStorage.getItem(KEY).then((v) => { if (v === 'light' || v === 'dark' || v === 'system') setPrefState(v); }).catch(() => undefined);
  }, [initial]);
  /* Клавиатура, системные окна и часы сверху должны быть в той же теме, что и приложение. */
  useEffect(() => {
    if (Platform.OS !== 'web') Appearance.setColorScheme(pref === 'system' ? 'unspecified' : pref);
  }, [pref]);
  const value = useMemo<Ctx>(() => {
    const dark = pref === 'dark' || (pref === 'system' && system === 'dark');
    return {
      palette: dark ? DARK : LIGHT,
      pref,
      setPref: (p) => { setPrefState(p); AsyncStorage.setItem(KEY, p).catch(() => undefined); },
    };
  }, [pref, system]);
  return <ThemeCtx.Provider value={value}>{children}</ThemeCtx.Provider>;
}

export const usePalette = () => useContext(ThemeCtx).palette;
export const useTheme = () => useContext(ThemeCtx);
export const THEME_TITLES: Record<ThemePref, string> = { system: 'Как в системе', light: 'Светлая', dark: 'Тёмная' };
