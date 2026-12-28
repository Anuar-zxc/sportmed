/* C1 «Показатели»: шесть карточек, 7 или 30 дней. */
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { router } from 'expo-router';
import { GradientCard, Icon, NoMonth, SampleNote, Screen, Segmented, Txt, Button, Glass } from '@/ui/kit';
import { ON_GRADIENT } from '@/ui/tokens';
import { METRIC_ORDER, useMetrics, withUnit } from '@/data/metrics';
import { useDemo } from '@/data/settings';

export default function Metrics() {
  const [range, setRange] = useState<'7' | '30'>('7');
  const demo = useDemo();
  const metrics = useMetrics(range === '7' ? 7 : 30);
  const none = METRIC_ORDER.every((id) => metrics[id].value == null);
  return (
    <Screen padBottom={120} gap={20}>
      <Txt v="title">Показатели</Txt>
      <Segmented items={[{ key: '7', title: '7 дней' }, { key: '30', title: '30 дней' }]} value={range} onChange={setRange} />
      {demo ? <SampleNote /> : null}
      {none && range === '7' ? (
        <Glass radius={24} style={{ padding: 20, gap: 14 }}>
          <View style={{ gap: 6 }}>
            <Txt v="body">Показателей пока нет</Txt>
            <Txt v="caption">Подключите браслет — заберём то, что он записал за 3 дня</Txt>
          </View>
          <Button title="Подключить браслет" onPress={() => router.push('/onboarding/pair')} />
        </Glass>
      ) : null}
      {range === '30' && (demo || none) ? <NoMonth /> : <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
        {METRIC_ORDER.map((id) => {
          const m = metrics[id];
          return (
            <Pressable key={id} style={{ width: '47.5%', flexGrow: 1 }} accessibilityRole="button" accessibilityLabel={`${m.title}: ${withUnit(m)}`} onPress={() => router.push(`/metric/${id}`)}>
              <GradientCard metric={m.metric} style={{ height: 150, padding: 18, justifyContent: 'space-between' }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                  <Icon name={m.icon} size={22} color={ON_GRADIENT.text} />
                  <Icon name="chev" size={16} color={ON_GRADIENT.text} />
                </View>
                <View style={{ gap: 2 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 4 }}>
                    <Txt v="num30">{m.value ?? '—'}</Txt>
                    {m.unit && m.value != null ? <Txt v="caption" white style={{ marginBottom: 2 }}>{m.unit}</Txt> : null}
                  </View>
                  <Txt v="caption" white>{id === 'pulse' ? 'Пульс покоя' : id === 'hrv' ? 'HRV' : m.short}</Txt>
                </View>
              </GradientCard>
            </Pressable>
          );
        })}
      </View>}
    </Screen>
  );
}
