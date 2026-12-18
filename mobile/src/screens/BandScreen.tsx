/* C3, C3.1, C3.2 «Браслет»: заряд, синхронизация, ночные замеры. Для спортсмена и для штаба. */
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Band, useBand } from '@/band';
import { Chip, Glass, Icon, Screen, Toggle, Txt } from '@/ui/kit';
import { MetricFill } from '@/ui/MetricFill';
import { PhotoHeader } from '@/ui/visuals';
import { usePalette } from '@/ui/theme';
import { demo } from '@/data/demo';

type Alert = { title: string; text: string; action: string; onPress: () => void };

export default function BandScreen() {
  const P = usePalette();
  const band = useBand();
  const params = useLocalSearchParams<{ state?: 'stale' | 'low' }>();
  const connected = band.status === 'connected';
  const battery = params.state === 'low' ? 12 : band.battery ?? demo.battery;
  const [remind, setRemind] = useState(false);
  const nightOn = band.settings ? band.settings.autoHrv === 'on' && band.settings.autoTemp === 'on' : true;
  const sync = async () => { if (connected) { await Band.refresh(); await Band.readHistory(); } else router.push('/onboarding/pair'); };

  let alert: Alert | null = null;
  if (params.state === 'stale') alert = { title: 'Данные не обновлялись 14 ч', text: 'Откройте приложение рядом с браслетом или включите Bluetooth', action: 'Попробовать снова', onPress: sync };
  else if (battery <= 15) alert = { title: `Заряд ${battery} %`, text: 'Зарядите днём, иначе ночные замеры пропадут', action: 'Как заряжать', onPress: () => router.push('/band/wear') };

  return (
    <View style={{ flex: 1, backgroundColor: P.bg }}>
      <Screen padBottom={120} gap={20}>
        <PhotoHeader source={require('../../assets/photos/band-wrist.jpg')} height={alert ? 240 : 380} />
        <Txt v="title" style={{ color: '#F4F3F1' }}>Браслет</Txt>
        <View style={{ height: alert ? 1 : 125 }} />
        {alert ? (
          <View style={{ backgroundColor: P.inv, borderRadius: 28, padding: 20, gap: 10 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}><Icon name="warn" size={20} color={P.onInv} /><Txt v="body" style={{ color: P.onInv, flex: 1 }}>{alert.title}</Txt></View>
            <Txt v="caption" style={{ color: P.onInv }}>{alert.text}</Txt>
            <Pressable accessibilityRole="button" onPress={alert.onPress} style={{ alignSelf: 'flex-start', height: 38, borderRadius: 19, paddingHorizontal: 16, justifyContent: 'center', backgroundColor: P.bg }}>
              <Txt v="caption" tone="ink">{alert.action}</Txt>
            </Pressable>
          </View>
        ) : null}
        <Glass radius={32} style={{ padding: 22, gap: 16 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <View style={{ flex: 1, gap: 6 }}>
              <Txt v="h2">{band.device?.name || 'E500'}</Txt>
              <Chip title={connected ? 'Подключён' : params.state ? 'Подключён' : 'Не подключён'} />
            </View>
            <View style={{ alignItems: 'flex-end' }}>
              <Txt v="num36" tone="ink" style={{ color: P.ink }}>{battery}%</Txt>
              <Txt v="caption">заряд</Txt>
            </View>
          </View>
          <View style={{ height: 6, borderRadius: 3, backgroundColor: P.track, overflow: 'hidden' }} accessibilityLabel={`Заряд ${battery} процентов`}>
            <View style={{ width: `${battery}%`, height: 6, borderRadius: 3, overflow: 'hidden' }}><MetricFill metric={battery <= 15 ? 'temp' : 'readiness'} radius={3} /></View>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Icon name="sync" size={16} color={P.muted} />
            <Txt v="caption" style={{ flex: 1 }}>{connected ? 'Подключён сейчас' : `Синхронизация сегодня в ${demo.sync}`}</Txt>
            <Pressable accessibilityRole="button" onPress={sync} hitSlop={10}><Txt v="caption" tone="ink">{connected || params.state ? 'Обновить' : 'Подключить'}</Txt></Pressable>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Icon name="heart" size={16} color={P.muted} />
            <Txt v="caption" style={{ flex: 1 }}>Пульс днём — каждые 10 минут, сам</Txt>
          </View>
        </Glass>
        <Glass style={{ padding: 20, gap: 14 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <Txt v="body" style={{ flex: 1 }}>Ночные замеры</Txt>
            <Toggle value={nightOn} label="Ночные замеры" onChange={() => { if (connected && !nightOn) Band.nightOn().catch(() => undefined); }} />
          </View>
          <View style={{ height: 1, backgroundColor: P.divider }} />
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <Txt v="body" style={{ flex: 1 }}>Напоминание надеть</Txt>
            <Toggle value={remind} onChange={setRemind} label="Напоминание надеть" />
          </View>
        </Glass>
        <Pressable accessibilityRole="button" onPress={() => router.push('/band/wear')} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Txt v="body" style={{ flex: 1 }}>Как носить браслет</Txt><Icon name="chev" size={18} />
        </Pressable>
        <Pressable accessibilityRole="button" onPress={() => Band.disconnect()} style={{ alignSelf: 'flex-start' }}>
          <Txt v="caption">Отвязать браслет</Txt>
        </Pressable>
      </Screen>
    </View>
  );
}
