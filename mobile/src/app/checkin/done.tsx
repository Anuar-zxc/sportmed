/* B4: чек-ин отправлен. */
import { Pressable, View } from 'react-native';
import { router } from 'expo-router';
import { Button, GradientCard, Icon, Screen, Spacer, Txt } from '@/ui/kit';
import { MetricFill } from '@/ui/MetricFill';
import { usePalette } from '@/ui/theme';
import { ON_GRADIENT } from '@/ui/tokens';
import { isRed, useMorning } from '@/data/checkin';
import { consentsOf, useLink } from '@/data/link';

export default function CheckinDone() {
  const P = usePalette();
  const { ecgAt, health } = useMorning();
  const { waiting, offline, problem, me } = useLink(), c = consentsOf(me);
  const kept = !(c.personal && c.health) ? 'Чек-ин на телефоне. Уйдёт, когда разрешат сбор данных' : problem || (waiting ? (offline ? 'Связи нет. Отправим, когда она появится' : 'Отправляем…') : '');
  return (
    <Screen footer={<>
      {health && (kept || isRed(health)) ? <Button title="Написать врачу" onPress={() => router.push('/send?to=doctor')} /> : null}
      <Button kind="secondary" title="На главную" onPress={() => router.dismissTo('/today')} />
    </>}>
      <Spacer />
      <View style={{ alignItems: 'center', gap: 16 }}>
        <View style={{ width: 120, height: 120, borderRadius: 60, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', boxShadow: P.shadowLift }}>
          <MetricFill metric="readiness" radius={60} />
          <Icon name="check" size={52} color={ON_GRADIENT.text} />
        </View>
        <Txt v="h2" style={{ textAlign: 'center' }}>{kept ? 'Чек-ин сохранён' : 'Чек-ин отправлен'}</Txt>
        <Txt v="text" style={{ textAlign: 'center' }}>{kept || (health ? 'Жалобу увидят врач и психолог команды' : ecgAt ? 'На утро всё' : 'Осталось одно дело на утро')}</Txt>
      </View>
      <Spacer />
      {ecgAt ? null : <Pressable accessibilityRole="button" accessibilityLabel="ЭКГ и HRV, 40 секунд" onPress={() => router.replace('/ecg')}>
        <GradientCard metric="ecg" radius={24} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14 }}>
          <View style={{ width: 36, height: 36, borderRadius: 12, backgroundColor: ON_GRADIENT.fill, alignItems: 'center', justifyContent: 'center' }}><Icon name="pulse" size={18} color={ON_GRADIENT.text} /></View>
          <View style={{ flex: 1 }}><Txt v="body" white>ЭКГ и HRV</Txt><Txt v="caption" white>40 секунд</Txt></View>
          <Icon name="chev" size={18} color={ON_GRADIENT.text} />
        </GradientCard>
      </Pressable>}
    </Screen>
  );
}
