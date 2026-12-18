/* C1 «Показатели»: шесть карточек, 7 или 30 дней. */
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { router } from 'expo-router';
import { GradientCard, Icon, Screen, Segmented, Txt } from '@/ui/kit';
import { ON_GRADIENT } from '@/ui/tokens';
import { METRICS, METRIC_ORDER } from '@/data/metrics';

export default function Metrics() {
  const [range, setRange] = useState<'7' | '30'>('7');
  return (
    <Screen padBottom={120} gap={20}>
      <Txt v="title">Показатели</Txt>
      <Segmented items={[{ key: '7', title: '7 дней' }, { key: '30', title: '30 дней' }]} value={range} onChange={setRange} />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
        {METRIC_ORDER.map((id) => {
          const m = METRICS[id];
          return (
            <Pressable key={id} style={{ width: '47.5%', flexGrow: 1 }} accessibilityRole="button" accessibilityLabel={`${m.title}: ${m.value} ${m.unit}`} onPress={() => router.push(`/metric/${id}`)}>
              <GradientCard metric={m.metric} style={{ height: 150, padding: 18, justifyContent: 'space-between' }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                  <Icon name={m.icon} size={22} color={ON_GRADIENT.text} />
                  <Icon name="chev" size={16} color={ON_GRADIENT.text} />
                </View>
                <View style={{ gap: 2 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 4 }}>
                    <Txt v="num30">{m.value}</Txt>
                    {m.unit ? <Txt v="caption" white style={{ marginBottom: 2 }}>{m.unit}</Txt> : null}
                  </View>
                  <Txt v="caption" white>{id === 'pulse' ? 'Пульс покоя' : id === 'hrv' ? 'HRV' : m.short}</Txt>
                </View>
              </GradientCard>
            </Pressable>
          );
        })}
      </View>
    </Screen>
  );
}
