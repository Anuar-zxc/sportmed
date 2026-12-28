/* A8: поиск и подключение браслета. На телефоне — свой список найденных браслетов,
 * в вебе (Chrome) — системное окно выбора Web Bluetooth. Без Bluetooth — показ из макета. */
import { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import { router } from 'expo-router';
import { Band, nativeBluetooth, useBand } from '@/band';
import type { FoundBand } from '@/band/webBluetoothShim';
import { bandErrorText, canRetryScan } from '@/band/errors';
import { ensureBluetoothPermission } from '@/band/permissions';
import { rememberBand } from '@/band/auto';
import { useSession } from '@/data/session';
import { Button, Chip, Glass, Icon, IconTile, Screen, StepHeader, TopBar, Txt } from '@/ui/kit';
import { Radar } from '@/ui/visuals';
import { usePalette } from '@/ui/theme';
import { ON_GRADIENT } from '@/ui/tokens';

const DEMO: FoundBand[] = [{ id: '18:95:9E:77:D7:49', name: 'E500', rssi: -52 }, { id: '89:0A:2C:EA:FD:0C', name: 'E500', rssi: -81 }];
const tail = (id: string) => '…' + id.replace(/-/g, ':').slice(-5);

export default function Pair() {
  const P = usePalette();
  const band = useBand();
  const { onboarded } = useSession();
  const demo = !nativeBluetooth && !Band.supported();
  const [found, setFound] = useState<FoundBand[]>(demo ? DEMO : []);
  const [sel, setSel] = useState<string | null>(demo ? DEMO[0].id : null);
  const [err, setErr] = useState('');

  useEffect(() => {
    if (!nativeBluetooth) return;
    let stop: (() => void) | undefined;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let left = false;
    const search = () => {
      if (left) return;
      stop?.();
      stop = nativeBluetooth!.scan((list) => { setErr(''); setFound(list); setSel((s) => s ?? list[0]?.id ?? null); }, (e) => {
        setErr(bandErrorText(e));
        // Bluetooth могут включить, пока экран открыт, — пробуем снова
        if (canRetryScan(e)) { clearTimeout(retry); retry = setTimeout(search, 2000); }
      });
    };
    ensureBluetoothPermission().then((ok) => {
      if (!ok) { setErr('Разрешите доступ к Bluetooth в настройках телефона'); return; }
      search();
    });
    return () => { left = true; clearTimeout(retry); stop?.(); };
  }, []);

  /* Экран открывают и в онбординге, и позже — с вкладки «Браслет» или из ЭКГ. */
  const connected = () => {
    if (!onboarded) router.push('/onboarding/permissions');
    else if (router.canGoBack()) router.back();
    else router.replace('/');
  };
  const connect = async () => {
    setErr('');
    if (demo) { connected(); return; }
    const b = found.find((f) => f.id === sel);
    if (nativeBluetooth && b) nativeBluetooth.choose(b);
    try {
      const st = await Band.connect();
      if (st.status === 'connected') { if (b) rememberBand(b); Band.readHistory().catch(() => undefined); connected(); }
    } catch (e) { setErr(bandErrorText(e)); }
  };

  const busy = band.status === 'connecting';
  return (
    <Screen footer={<><Button title={busy ? 'Подключаем…' : 'Подключить'} disabled={busy || (!!nativeBluetooth && !sel)} onPress={connect} />
      {onboarded ? null : <Button kind="secondary" title="Подключить позже" onPress={() => router.push('/onboarding/done')} />}</>}>
      {onboarded ? <TopBar title="Подключение браслета" /> : <StepHeader step={4} total={5} />}
      <Radar><Icon name="band" size={36} color={ON_GRADIENT.text} /></Radar>
      <View style={{ gap: 8 }}>
        <Txt v="title" style={{ textAlign: 'center' }}>Ищем браслет</Txt>
        <Txt v="text" style={{ textAlign: 'center' }}>Наденьте его и держите телефон рядом</Txt>
      </View>
      <View style={{ gap: 12 }}>
        {found.map((b) => {
          const on = b.id === sel;
          const near = (b.rssi ?? -100) > -70;
          return (
            <Pressable key={b.id} accessibilityRole="radio" accessibilityState={{ checked: on }} accessibilityLabel={`${b.name} ${tail(b.id)}, ${near ? 'рядом' : 'дальше'}`} onPress={() => setSel(b.id)}>
              <Glass radius={26} style={[{ padding: 16, flexDirection: 'row', alignItems: 'center', gap: 14, opacity: on ? 1 : 0.7 }, on && { borderColor: P.ink, borderWidth: 1.5 }]}>
                <IconTile icon="band" dark size={44} />
                <View style={{ flex: 1, gap: 2 }}><Txt v="body">{b.name}</Txt><Txt v="caption">{tail(b.id)}</Txt></View>
                <Chip title={near ? 'рядом' : 'дальше'} />
              </Glass>
            </Pressable>
          );
        })}
        {err ? <Txt v="caption" tone="ink" style={{ textAlign: 'center' }}>{err}</Txt>
          : !demo && nativeBluetooth && !found.length ? <Txt v="caption" style={{ textAlign: 'center' }}>Ищем браслеты рядом…</Txt> : null}
      </View>
    </Screen>
  );
}
