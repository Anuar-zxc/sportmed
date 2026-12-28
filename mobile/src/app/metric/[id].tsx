/* C2, C2.1–C2.3: подробно о показателе — график за 7 дней, личная норма, связанные показатели. */
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Chip, Glass, Icon, IconTile, NoMonth, SampleNote, Screen, Segmented, TopBar, Txt } from '@/ui/kit';
import { GradientHero } from '@/ui/visuals';
import { GradientChart } from '@/ui/charts';
import { usePalette } from '@/ui/theme';
import { useMetrics, withUnit, type MetricId } from '@/data/metrics';
import { settingsStore, updateSettings, useDemo } from '@/data/settings';
import { GOALS, spaced } from '@/data/steps';
import { Pills } from '@/ui/form';

export default function MetricDetail() {
  const P = usePalette();
  const { id } = useLocalSearchParams<{ id: MetricId }>();
  const [range, setRange] = useState<'7' | '30'>('7');
  const demo = useDemo();
  const { goal } = settingsStore.use();
  const metrics = useMetrics(range === '7' ? 7 : 30);
  const m = metrics[id] ?? metrics.pulse;
  return (
    <View style={{ flex: 1, backgroundColor: P.bg }}>
      <Screen gap={20}>
        <GradientHero metric={m.metric} height={m.values.some((v) => v != null && v > 0) ? 500 : 350} />
        <TopBar title={m.title} onGradient />
        <View style={{ gap: 10, marginTop: 28 }}>
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 6 }}>
            <Txt v="num88">{m.value ?? '—'}</Txt>
            {m.unit && m.value != null ? <Txt v="body" white style={{ marginBottom: 8 }}>{m.unit}</Txt> : null}
          </View>
          <Chip kind="onGradient" title={m.chip} />
        </View>
        <GradientChart values={m.values} days={m.days} norm={m.norm} kind={m.kind} />
        <View style={{ height: 28 }} />
        <Segmented items={[{ key: '7', title: '7 дней' }, { key: '30', title: '30 дней' }]} value={range} onChange={setRange} />
        {demo ? <SampleNote /> : null}
        {range === '30' && (demo || m.value == null) ? <NoMonth /> : null}
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Icon name="info" size={16} color={P.muted} />
          <Txt v="caption" style={{ flex: 1 }}>{m.note}</Txt>
        </View>
        {m.id === 'steps' ? <View style={{ gap: 10 }}><Txt v="body">Цель на день</Txt><Pills items={GOALS.map((g) => ({ key: g, title: spaced(g) }))} value={[goal]} onChange={(g) => updateSettings({ goal: g })} /></View> : null}
        <View style={{ flexDirection: 'row', gap: 10 }}>
          {m.related.map((rid) => {
            const r = metrics[rid];
            return (
              <Pressable key={rid} style={{ flex: 1 }} accessibilityRole="button" onPress={() => router.replace(`/metric/${rid}`)}>
                <Glass radius={22} style={{ padding: 14, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                  <IconTile icon={r.icon} metric={r.metric} size={36} radius={12} />
                  <View><Txt v="caption">{r.short}</Txt><Txt v="body">{withUnit(r)}</Txt></View>
                </Glass>
              </Pressable>
            );
          })}
        </View>
      </Screen>
    </View>
  );
}
