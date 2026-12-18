/* B2 «Почему 78»: из чего сложилась готовность. */
import { View } from 'react-native';
import { Chip, Glass, Icon, IconTile, Row, Screen, Spacer, TopBar, Txt } from '@/ui/kit';
import { GradientHero } from '@/ui/visuals';
import { MetricFill } from '@/ui/MetricFill';
import { usePalette } from '@/ui/theme';
import { demo } from '@/data/demo';

export default function Readiness() {
  const P = usePalette();
  const max = Math.max(...demo.week);
  return (
    <View style={{ flex: 1, backgroundColor: P.bg }}>
      <Screen>
        <GradientHero metric="readiness" height={370} />
        <TopBar title="Готовность" onGradient />
        <Spacer h={24} />
        <View style={{ gap: 12 }}>
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 6 }}>
            <Txt v="num88">{demo.readiness}</Txt>
            <Txt v="body" white style={{ marginBottom: 8 }}>/100</Txt>
          </View>
          <Chip kind="onGradient" title={demo.readinessNote} />
        </View>
        <Spacer h={60} />
        <Txt v="h2">Почему так</Txt>
        <Glass style={{ padding: 8, marginTop: -6 }}>
          <View style={{ paddingHorizontal: 12 }}>
            <Row left={<IconTile icon="heart" metric="pulse" />} title="Пульс покоя" right={<Txt v="text">в норме</Txt>} />
            <Row left={<IconTile icon="pulse" metric="hrv" />} title="HRV" right={<Txt v="text">в норме</Txt>} />
            <Row left={<IconTile icon="moon" metric="sleep" />} title="Сон" right={<Txt v="text">{demo.sleepLong}</Txt>} last />
          </View>
        </Glass>
        <Glass radius={24} style={{ padding: 18, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Icon name="spark" size={20} />
          <Txt v="text" tone="ink" style={{ flex: 1 }}>Мышечная боль чуть выше обычного — разомнитесь подольше</Txt>
        </Glass>
        <Glass radius={24} style={{ padding: 18, gap: 12 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <Txt v="body" style={{ flex: 1 }}>7 дней</Txt><Txt v="caption">стабильно</Txt>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8, height: 53 }} accessibilityLabel="Готовность за 7 дней, стабильно">
            {demo.week.map((v, i) => {
              const last = i === demo.week.length - 1;
              return (
                <View key={i} style={{ flex: 1, height: Math.round((v / max) * 53), borderRadius: 6, overflow: 'hidden', backgroundColor: last ? undefined : P.track }}>
                  {last ? <MetricFill metric="readiness" radius={6} /> : null}
                </View>
              );
            })}
          </View>
        </Glass>
      </Screen>
    </View>
  );
}
