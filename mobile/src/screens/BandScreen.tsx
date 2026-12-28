/* C3, C3.1, C3.2 «Браслет»: заряд, синхронизация, ночные замеры. Для спортсмена и для штаба. */
import { Alert as Dialog, Pressable, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Band, useBand } from '@/band';
import { Chip, Glass, GradientCard, Icon, SampleNote, Screen, Toggle, Txt } from '@/ui/kit';
import { MetricFill } from '@/ui/MetricFill';
import { PhotoHeader } from '@/ui/visuals';
import { usePalette } from '@/ui/theme';
import { demo } from '@/data/demo';
import { connectMine, forgetBand, myBand } from '@/band/auto';
import { bandLog } from '@/data/bandLog';
import { dayKey, dayTitle, hhmm, hoursSince } from '@/data/dates';
import { setEvening } from '@/data/reminders';
import { settingsStore, useDemo } from '@/data/settings';

type Alert = { title: string; text: string; action: string; onPress: () => void };

export default function BandScreen() {
  const P = usePalette();
  const band = useBand();
  const params = useLocalSearchParams<{ state?: 'stale' | 'low' }>();
  const connected = band.status === 'connected';
  const sample = useDemo() && !connected;
  const battery = params.state === 'low' ? 12 : band.battery ?? (sample ? demo.battery : null);
  const remind = settingsStore.use().evening;
  const setRemind = (on: boolean) => { setEvening(on).then((ok) => { if (!ok) Dialog.alert('Уведомления выключены', 'Разрешите их для SportMed в настройках телефона'); }).catch(() => undefined); };
  const nightOn = band.settings ? band.settings.autoHrv === 'on' && band.settings.autoTemp === 'on' : sample || connected;
  const mine = myBand.use().id, { spot, syncAt } = bandLog.use();
  const reading = band.history?.status === 'reading';
  const sync = async () => {
    try {
      if (connected) { await Band.refresh(); await Band.readHistory(); }
      else if (!mine || !(await connectMine())) router.push('/onboarding/pair');
    } catch { if (!connected) router.push('/onboarding/pair'); }
  };
  const lastOf = (kind: 'hr' | 'spo2') => { const x = spot.find((s) => s.kind === kind); return x && dayKey(new Date(x.t)) === dayKey() ? { v: x.value, t: hhmm(x.t) } : null; };

  const stale = params.state === 'stale' ? 14 : mine && syncAt && !connected && band.status === 'idle' && hoursSince(syncAt) >= 24 ? Math.floor(hoursSince(syncAt)) : 0;
  let alert: Alert | null = null;
  if (stale) alert = { title: stale < 48 ? `Данные не обновлялись ${stale} ч` : `Данные не обновлялись ${Math.floor(stale / 24)} дн.`, text: 'Откройте приложение рядом с браслетом или включите Bluetooth', action: 'Попробовать снова', onPress: sync };
  else if (battery != null && battery <= 15) alert = { title: `Заряд ${battery} %`, text: 'Зарядите днём, иначе ночные замеры пропадут', action: 'Как заряжать', onPress: () => router.push('/band/wear') };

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
        {sample ? <SampleNote /> : null}
        <Glass radius={32} style={{ padding: 22, gap: 16 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <View style={{ flex: 1, gap: 6 }}>
              <Txt v="h2">{band.device?.name || 'E500'}</Txt>
              <Chip title={band.status === 'connecting' ? 'Подключаем…' : connected ? 'Подключён' : params.state ? 'Подключён' : 'Не подключён'} />
            </View>
            <View style={{ alignItems: 'flex-end' }}>
              <Txt v="num36" tone="ink" style={{ color: P.ink }}>{battery == null ? '—' : `${battery}%`}</Txt>
              <Txt v="caption">заряд</Txt>
            </View>
          </View>
          {battery == null ? null : <View style={{ height: 6, borderRadius: 3, backgroundColor: P.track, overflow: 'hidden' }} accessibilityLabel={`Заряд ${battery} процентов`}>
            <View style={{ width: `${battery}%`, height: 6, borderRadius: 3, overflow: 'hidden' }}><MetricFill metric={battery <= 15 ? 'temp' : 'readiness'} radius={3} /></View>
          </View>}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Icon name="sync" size={16} color={P.muted} />
            <Txt v="caption" style={{ flex: 1 }}>{reading ? `Забираем историю: день ${(band.history?.day ?? 0) + 1} из ${band.history?.total ?? 3}` : connected ? (syncAt ? `История обновлена в ${hhmm(syncAt)}` : 'Данные обновляются сами') : sample ? `Синхронизация сегодня в ${demo.sync}` : syncAt ? `Обновлено: ${dayTitle(dayKey(new Date(syncAt))).toLowerCase()}, ${hhmm(syncAt)}` : 'Подключите, чтобы забрать данные'}</Txt>
            <Pressable accessibilityRole="button" onPress={sync} hitSlop={10}><Txt v="caption" tone="ink">{connected || params.state ? 'Обновить' : 'Подключить'}</Txt></Pressable>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Icon name="heart" size={16} color={P.muted} />
            <Txt v="caption" style={{ flex: 1 }}>Пульс днём — каждые 10 минут, сам</Txt>
          </View>
        </Glass>
        <View style={{ flexDirection: 'row', gap: 12 }}>
          {([['hr', 'pulse', 'heart', 'Пульс', 'уд/мин'], ['spo2', 'spo2', 'drop', 'Кислород', '%']] as const).map(([kind, metric, icon, title, unit]) => {
            const x = lastOf(kind);
            return (
              <Pressable key={kind} style={{ flex: 1 }} accessibilityRole="button" accessibilityLabel={`Измерить: ${title}`} onPress={() => router.push(`/measure/${kind}`)}>
                <GradientCard metric={metric} style={{ height: 132, padding: 18, justifyContent: 'space-between' }}>
                  <Icon name={icon} size={22} color="#FFFFFF" />
                  <View style={{ gap: 2 }}><Txt v="body" white>{x ? `${x.v} ${unit}` : 'Измерить'}</Txt><Txt v="caption" white>{x ? `${title} · ${x.t}` : title}</Txt></View>
                </GradientCard>
              </Pressable>
            );
          })}
        </View>
        <Glass style={{ padding: 20, gap: 14 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <Txt v="body" style={{ flex: 1 }}>Ночные замеры</Txt>
            <Toggle value={nightOn} label="Ночные замеры" onChange={() => { if (!connected) router.push('/onboarding/pair'); else if (!nightOn) Band.nightOn().catch(() => undefined); }} />
          </View>
          <View style={{ height: 1, backgroundColor: P.divider }} />
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <View style={{ flex: 1, gap: 2 }}><Txt v="body">Напоминание надеть</Txt><Txt v="caption">каждый день в 21:30</Txt></View>
            <Toggle value={remind} onChange={setRemind} label="Напоминание надеть" />
          </View>
        </Glass>
        <Pressable accessibilityRole="button" onPress={() => router.push('/band/wear')} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Txt v="body" style={{ flex: 1 }}>Как носить браслет</Txt><Icon name="chev" size={18} />
        </Pressable>
        {connected || mine ? <Pressable accessibilityRole="button" onPress={forgetBand} style={{ alignSelf: 'flex-start' }}>
          <Txt v="caption">Отвязать браслет</Txt>
        </Pressable> : null}
      </Screen>
    </View>
  );
}
