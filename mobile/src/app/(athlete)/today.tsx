/* B1 «Сегодня» — главный экран спортсмена. */
import { Pressable, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { Chip, Glass, GradientCard, Icon, IconTile, Screen, Txt } from '@/ui/kit';
import { ON_GRADIENT, R, type MetricKey } from '@/ui/tokens';
import { demo } from '@/data/demo';
import { useBand } from '@/band';

function SmallMetric({ metric, value, label, href }: { metric: MetricKey; value: string | number; label: string; href: string }) {
  return (
    <Pressable style={{ flex: 1 }} accessibilityRole="button" accessibilityLabel={`${label}: ${value}`} onPress={() => router.push(href as never)}>
      <GradientCard metric={metric} radius={R.card} style={st.small}>
        <Txt v="num22" white>{value}</Txt>
        <Txt v="caption" white>{label}</Txt>
      </GradientCard>
    </Pressable>
  );
}

export default function Today() {
  const band = useBand();
  const battery = band.battery ?? demo.battery;
  return (
    <Screen padBottom={120} style={{ gap: 20 }}>
      <View style={st.head}>
        <View style={{ flex: 1, gap: 2 }}>
          <Txt v="caption">{demo.today}</Txt>
          <Txt v="h2">Доброе утро</Txt>
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel={`Браслет, заряд ${battery}%`} onPress={() => router.push('/band')}>
          <Glass radius={22} style={st.batt}>
            <Icon name="band" size={16} />
            <Txt v="caption" tone="ink">{battery}%</Txt>
          </Glass>
        </Pressable>
      </View>

      <Pressable accessibilityRole="button" accessibilityLabel={`Готовность ${demo.readiness} из 100`} onPress={() => router.push('/readiness')}>
        <GradientCard metric="readiness" radius={R.hero} style={st.hero}>
          <View style={st.heroTop}>
            <Txt v="body" white style={{ flex: 1 }}>Готовность</Txt>
            <View style={st.round36}><Icon name="arrowUpRight" size={18} color={ON_GRADIENT.text} /></View>
          </View>
          <View style={st.big}>
            <Txt v="num88">{demo.readiness}</Txt>
            <Txt v="body" white style={{ marginBottom: 8 }}>/100</Txt>
          </View>
          <Chip kind="onGradient" title={demo.readinessNote} />
          <Txt v="text" white>{demo.plan}</Txt>
        </GradientCard>
      </Pressable>

      <View style={st.section}>
        <Txt v="body" style={{ flex: 1 }}>Утро</Txt>
        <Txt v="caption">0 из 2</Txt>
      </View>

      <View style={st.pair}>
        <Pressable style={{ flex: 1 }} accessibilityRole="button" accessibilityLabel="Чек-ин, 1 минута" onPress={() => router.push('/checkin/1')}>
          <Glass style={st.task}>
            <View style={st.taskTop}><IconTile icon="clip" dark /><Icon name="chev" size={18} /></View>
            <View style={{ gap: 2 }}><Txt v="body">Чек-ин</Txt><Txt v="caption">1 минута</Txt></View>
          </Glass>
        </Pressable>
        <Pressable style={{ flex: 1 }} accessibilityRole="button" accessibilityLabel="ЭКГ и HRV, 40 секунд" onPress={() => router.push('/ecg')}>
          <GradientCard metric="ecg" style={st.task}>
            <View style={st.taskTop}>
              <View style={[st.tile40]}><Icon name="pulse" size={18} color={ON_GRADIENT.text} /></View>
              <Icon name="chev" size={18} color={ON_GRADIENT.text} />
            </View>
            <View style={{ gap: 2 }}><Txt v="body" white>ЭКГ и HRV</Txt><Txt v="caption" white>40 секунд</Txt></View>
          </GradientCard>
        </Pressable>
      </View>

      <View style={[st.pair, { gap: 10 }]}>
        <SmallMetric metric="sleep" value={demo.sleep} label="Сон" href="/metric/sleep" />
        <SmallMetric metric="pulse" value={demo.restingHr} label="Пульс" href="/metric/pulse" />
        <SmallMetric metric="hrv" value={demo.hrv} label="HRV" href="/metric/hrv" />
      </View>
    </Screen>
  );
}

const st = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  batt: { height: 40, flexDirection: 'row', alignItems: 'center', gap: 6, paddingLeft: 12, paddingRight: 14 },
  hero: { padding: 24, gap: 14 },
  heroTop: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 36 },
  round36: { width: 36, height: 36, borderRadius: 18, backgroundColor: ON_GRADIENT.fill, alignItems: 'center', justifyContent: 'center' },
  big: { flexDirection: 'row', alignItems: 'flex-end', gap: 6 },
  section: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  pair: { flexDirection: 'row', gap: 12 },
  task: { height: 140, padding: 18, justifyContent: 'space-between' },
  taskTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  tile40: { width: 40, height: 40, borderRadius: 14, backgroundColor: ON_GRADIENT.fill, alignItems: 'center', justifyContent: 'center' },
  small: { height: 74, padding: 14, gap: 2 },
});
