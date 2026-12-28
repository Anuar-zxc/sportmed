/* A9: доступы, чтобы браслет работал 24/7. */
import { useState, type ReactNode } from 'react';
import { Alert, Platform, Pressable, View } from 'react-native';
import { router } from 'expo-router';
import { Band, useBand } from '@/band';
import { Button, Glass, Icon, IconTile, Screen, Spacer, StepHeader, Title, Toggle, Txt } from '@/ui/kit';
import { usePalette } from '@/ui/theme';
import { setMorning } from '@/data/reminders';
import { settingsStore } from '@/data/settings';
import type { IconName } from '@/ui/icons';

function Tile({ icon, title, right, children, onPress }: { icon: IconName; title: string; right?: ReactNode; children?: ReactNode; onPress?: () => void }) {
  const body = (
    <Glass radius={26} style={{ height: 150, padding: 18, justifyContent: 'space-between' }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <IconTile icon={icon} />
        {right}
      </View>
      <View style={{ gap: 4 }}><Txt v="body">{title}</Txt>{children}</View>
    </Glass>
  );
  return <View style={{ flex: 1 }}>{onPress ? <Pressable accessibilityRole="button" onPress={onPress}>{body}</Pressable> : body}</View>;
}

export default function Permissions() {
  const P = usePalette();
  const band = useBand();
  const notify = settingsStore.use().morning != null;
  const setNotify = (on: boolean) => { setMorning(on ? '08:00' : null).then((ok) => { if (!ok) Alert.alert('Уведомления выключены', 'Разрешите их для SportMed в настройках телефона'); }).catch(() => undefined); };
  const nightOn = band.settings ? band.settings.autoHrv === 'on' && band.settings.autoTemp === 'on' : true;
  const [nightBusy, setNightBusy] = useState(false);
  const toggleNight = async () => {
    if (band.status !== 'connected' || nightOn) return;
    setNightBusy(true);
    try { await Band.nightOn(); } finally { setNightBusy(false); }
  };
  return (
    <Screen footer={<Button title="Готово" onPress={() => router.push('/onboarding/done')} />}>
      <StepHeader step={5} total={5} />
      <Spacer h={32} />
      <Title title={'Чтобы браслет\nработал 24/7'} sub="Телефон забирает данные в фоне" />
      <View style={{ gap: 12 }}>
        <View style={{ flexDirection: 'row', gap: 12 }}>
          <Tile icon="bluetooth" title="Bluetooth" right={<View style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: P.inv, alignItems: 'center', justifyContent: 'center' }}><Icon name="check" size={16} color={P.onInv} /></View>} />
          <Tile icon="bell" title="Уведомления" right={<Toggle value={notify} onChange={setNotify} label="Уведомления" />} />
        </View>
        <View style={{ flexDirection: 'row', gap: 12 }}>
          <Tile icon="battery" title="Работа в фоне" onPress={() => router.push('/onboarding/background')}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}><Txt v="caption" tone="ink">{Platform.OS === 'ios' ? 'Как это работает' : 'Настроить'}</Txt><Icon name="chev" size={14} /></View>
          </Tile>
          <Tile icon="moon" title="Ночные замеры" right={<Toggle value={nightOn || nightBusy} onChange={toggleNight} label="Ночные замеры" />} />
        </View>
      </View>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Icon name="info" size={16} color={P.muted} />
        <Txt v="caption" style={{ flex: 1 }}>Не смахивайте приложение из списка открытых — иначе телефон перестанет забирать данные ночью</Txt>
      </View>
    </Screen>
  );
}
