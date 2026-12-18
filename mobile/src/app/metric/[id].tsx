/* C2, C2.1–C2.3: подробно о показателе — график за 7 дней, личная норма, связанные показатели. */
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Chip, Glass, Icon, IconTile, Screen, Segmented, TopBar, Txt } from '@/ui/kit';
import { GradientHero } from '@/ui/visuals';
import { GradientChart } from '@/ui/charts';
import { usePalette } from '@/ui/theme';
import { METRICS, relatedValue, type MetricId } from '@/data/metrics';
import { demo } from '@/data/demo';

export default function MetricDetail() {
  const P = usePalette();
  const { id } = useLocalSearchParams<{ id: MetricId }>();
  const m = METRICS[id as MetricId] ?? METRICS.pulse;
  const [range, setRange] = useState<'7' | '30'>('7');
  return (
    <View style={{ flex: 1, backgroundColor: P.bg }}>
      <Screen gap={20}>
        <GradientHero metric={m.metric} height={500} />
        <TopBar title={m.title} onGradient />
        <View style={{ gap: 10, marginTop: 28 }}>
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 6 }}>
            <Txt v="num88">{m.value}</Txt>
            {m.unit ? <Txt v="body" white style={{ marginBottom: 8 }}>{m.unit}</Txt> : null}
          </View>
          <Chip kind="onGradient" title={m.chip} />
        </View>
        <GradientChart values={m.values} days={demo.days} norm={m.norm} kind={m.kind} />
        <View style={{ height: 28 }} />
        <Segmented items={[{ key: '7', title: '7 дней' }, { key: '30', title: '30 дней' }]} value={range} onChange={setRange} />
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Icon name="info" size={16} color={P.muted} />
          <Txt v="caption" style={{ flex: 1 }}>{m.note}</Txt>
        </View>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          {m.related.map((rid) => {
            const r = METRICS[rid];
            return (
              <Pressable key={rid} style={{ flex: 1 }} accessibilityRole="button" onPress={() => router.replace(`/metric/${rid}`)}>
                <Glass radius={22} style={{ padding: 14, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                  <IconTile icon={r.icon} metric={r.metric} size={36} radius={12} />
                  <View><Txt v="caption">{r.short}</Txt><Txt v="body">{relatedValue(rid)}</Txt></View>
                </Glass>
              </Pressable>
            );
          })}
        </View>
      </Screen>
    </View>
  );
}
