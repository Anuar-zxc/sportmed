/* B2 «Почему 78»: из чего сложилась цифра на главной — самочувствие по чек-ину или готовность-пример. */
import { View } from 'react-native';
import { Chip, Glass, Icon, IconTile, Row, SampleNote, Screen, Spacer, TopBar, Txt } from '@/ui/kit';
import { GradientHero } from '@/ui/visuals';
import { MetricFill } from '@/ui/MetricFill';
import { usePalette } from '@/ui/theme';
import { demo } from '@/data/demo';
import { QUESTIONS, answerText, useLoadWeek, useMorning, useWeek, weakest, wellness, wellnessNote } from '@/data/checkin';
import { last7Days } from '@/data/dates';
import { useDemo } from '@/data/settings';

export default function Readiness() {
  const P = usePalette();
  const sample = useDemo();
  const m = useMorning();
  const own = useWeek();
  const week: (number | null)[] = sample ? demo.week.map((v) => v * 10) : own;
  const days = last7Days();
  const value = sample ? demo.readiness : wellness(m);
  const load = useLoadWeek(), low = weakest(m);
  return (
    <View style={{ flex: 1, backgroundColor: P.bg }}>
      <Screen>
        <GradientHero metric="readiness" height={370} />
        <TopBar title={sample ? 'Готовность' : 'Самочувствие'} onGradient />
        <Spacer h={24} />
        <View style={{ gap: 12 }}>
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 6 }}>
            <Txt v="num88">{value ?? '—'}</Txt>
            <Txt v="body" white style={{ marginBottom: 8 }}>/100</Txt>
          </View>
          <Chip kind="onGradient" title={sample ? demo.readinessNote : value == null ? 'нужен чек-ин' : wellnessNote(value)} />
        </View>
        <Spacer h={60} />
        {sample ? <SampleNote /> : null}
        <Txt v="h2">Почему так</Txt>
        <Glass style={{ padding: 8, marginTop: -6 }}>
          <View style={{ paddingHorizontal: 12 }}>
            {sample ? <>
            <Row left={<IconTile icon="heart" metric="pulse" />} title="Пульс покоя" right={<Txt v="text">в норме</Txt>} />
            <Row left={<IconTile icon="pulse" metric="hrv" />} title="HRV" right={<Txt v="text">в норме</Txt>} />
            <Row left={<IconTile icon="moon" metric="sleep" />} title="Сон" right={<Txt v="text">{demo.sleepLong}</Txt>} last />
            </> : <>
              {QUESTIONS.map((q) => <Row key={q.key} title={q.short} right={<Txt v="text">{answerText(q, m.answers[q.key])}</Txt>} />)}
              <Row title="Нагрузка за 7 дней" sub="минуты × тяжесть" right={<Txt v="text">{load.reduce((a, b) => a + b, 0) || '—'}</Txt>} last />
            </>}
          </View>
        </Glass>
        <Glass radius={24} style={{ padding: 18, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Icon name="spark" size={20} />
          <Txt v="text" tone="ink" style={{ flex: 1 }}>{sample ? 'Мышечная боль чуть выше обычного — разомнитесь подольше' : value == null ? 'Пройдите чек-ин — здесь появится разбор' : low ? `Слабое место сегодня — ${low.short.toLowerCase()}. Скажите об этом тренеру` : 'Слабых мест сегодня нет'}</Txt>
        </Glass>
        <Glass radius={24} style={{ padding: 18, gap: 12 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <Txt v="body" style={{ flex: 1 }}>7 дней</Txt><Txt v="caption">{sample ? 'стабильно' : `чек-инов: ${week.filter((v) => v != null).length} из 7`}</Txt>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8, height: 53 }} accessibilityLabel="По дням за неделю">
            {week.map((v, i) => {
              const last = i === week.length - 1 && v != null;
              return (
                <View key={i} style={{ flex: 1, height: v == null ? 4 : Math.max(8, Math.round((v / 100) * 53)), borderRadius: 6, overflow: 'hidden', backgroundColor: last ? undefined : P.track }}>
                  {last ? <MetricFill metric="readiness" radius={6} /> : null}
                </View>
              );
            })}
          </View>
          <View style={{ flexDirection: 'row', gap: 8 }}>{days.map((d, i) => <Txt key={i} v="caption" style={{ flex: 1, textAlign: 'center' }}>{d}</Txt>)}</View>
        </Glass>
      </Screen>
    </View>
  );
}
