import { useEffect, useState } from 'react';
import { LogBox, Platform } from 'react-native';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as SystemUI from 'expo-system-ui';
import { useFonts } from 'expo-font';
import { Unbounded_300Light, Unbounded_400Regular } from '@expo-google-fonts/unbounded';
import { Inter_400Regular, Inter_500Medium, Inter_600SemiBold } from '@expo-google-fonts/inter';
import { useAutoBand } from '@/band/auto';
import { useBandLogging } from '@/data/bandLog';
import { usePhoneSteps } from '@/data/steps';
import { LockGate } from '@/ui/LockGate';
import { accountStore, useSignedIn } from '@/data/auth';
import { isStaff, namesStore, useSession } from '@/data/session';
import { settingsStore } from '@/data/settings';
import { ThemeProvider, usePalette, type ThemePref } from '@/ui/theme';

/* Безвредное предупреждение React Native: его плашка в отладочной сборке закрывает нижние кнопки. */
LogBox.ignoreLogs([/onAnimatedValueUpdate/]);

/* Для проверки макетов в веб-сборке: ?theme=dark или ?theme=light. */
function urlTheme(): ThemePref | undefined {
  const loc = (globalThis as { location?: { search?: string } }).location;
  const m = loc?.search?.match(/theme=(dark|light)/);
  return m ? (m[1] as ThemePref) : undefined;
}

function Root() {
  const P = usePalette();
  const s = useSession();
  const staff = isStaff(s.role);
  const inside = useSignedIn() && s.onboarded; // вошли и прошли знакомство
  useBandLogging();
  usePhoneSteps();
  useAutoBand(inside && !staff);
  const bar = P.scheme === 'dark' ? 'light' : 'dark';
  useEffect(() => { if (Platform.OS !== 'web') SystemUI.setBackgroundColorAsync(P.bg).catch(() => undefined); }, [P.bg]);
  const [ready, setReady] = useState(false);
  useEffect(() => { Promise.all([settingsStore.ready, namesStore.ready, accountStore.ready]).then(() => setReady(true)); }, []);
  /* Вошли в прошлой версии приложения: имя ещё не запомнено для этой роли. */
  useEffect(() => { if (ready && s.onboarded && s.name && !namesStore.get()[s.role]) namesStore.set({ ...namesStore.get(), [s.role]: s.name }); }, [ready, s.onboarded, s.name, s.role]);
  /* Роль и защита входа ещё не прочитаны — не знаем, что можно показывать. */
  if (!s.loaded || !ready) return null;
  return (
    <LockGate>
      <StatusBar style={bar} />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: P.bg }, animation: 'slide_from_right', statusBarStyle: bar }}>
        <Stack.Screen name="index" />
        {/* Экраны по роли: ссылкой sportmed://… чужой раздел не открыть. */}
        <Stack.Protected guard={inside && !staff}>
          <Stack.Screen name="(athlete)" />
          <Stack.Screen name="readiness" />
          <Stack.Screen name="metric/[id]" />
          <Stack.Screen name="checkin/[step]" />
          <Stack.Screen name="checkin/done" />
          <Stack.Screen name="report" />
          <Stack.Screen name="training" />
          <Stack.Screen name="weekly" />
          <Stack.Screen name="diary" />
          <Stack.Screen name="send" />
          <Stack.Screen name="measure/[kind]" />
          <Stack.Screen name="ecg/index" />
          <Stack.Screen name="ecg/measure" />
        </Stack.Protected>
        <Stack.Protected guard={inside && staff}>
          <Stack.Screen name="(staff)" />
          <Stack.Screen name="athlete/[id]" />
          <Stack.Screen name="decision/[id]" />
        </Stack.Protected>
        <Stack.Protected guard={inside && !staff}>
          <Stack.Screen name="ecg/result" />
        </Stack.Protected>
        <Stack.Protected guard={inside && !staff}>
          <Stack.Screen name="band/wear" />
        </Stack.Protected>
      </Stack>
    </LockGate>
  );
}

export default function RootLayout() {
  const [loaded] = useFonts({ Unbounded_300Light, Unbounded_400Regular, Inter_400Regular, Inter_500Medium, Inter_600SemiBold });
  if (!loaded) return null;
  return (
    <ThemeProvider initial={urlTheme()}>
      <Root />
    </ThemeProvider>
  );
}
