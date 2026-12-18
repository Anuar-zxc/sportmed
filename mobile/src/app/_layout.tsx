import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useFonts } from 'expo-font';
import { Unbounded_300Light, Unbounded_400Regular } from '@expo-google-fonts/unbounded';
import { Inter_400Regular, Inter_500Medium, Inter_600SemiBold } from '@expo-google-fonts/inter';
import { ThemeProvider, usePalette, type ThemePref } from '@/ui/theme';

/* Для проверки макетов в веб-сборке: ?theme=dark или ?theme=light. */
function urlTheme(): ThemePref | undefined {
  const loc = (globalThis as { location?: { search?: string } }).location;
  const m = loc?.search?.match(/theme=(dark|light)/);
  return m ? (m[1] as ThemePref) : undefined;
}

function Root() {
  const P = usePalette();
  return (
    <>
      <StatusBar style={P.scheme === 'dark' ? 'light' : 'dark'} />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: P.bg }, animation: 'slide_from_right' }} />
    </>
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
