/* B2 «Почему так»: из чего сложилась готовность. Причины и прогноз — готовые фразы из расчётов сайта. */
import { View } from 'react-native';
import { Chip, Glass, Icon, IconTile, Row, SampleNote, Screen, Spacer, TopBar, Txt } from '@/ui/kit';
import { GradientHero } from '@/ui/visuals';
import { MetricFill } from '@/ui/MetricFill';
import { usePalette } from '@/ui/theme';
import { demo } from '@/data/demo';
import { COMPLAINT, QUESTIONS, answerText, complaint, healthNote, readinessOf, useMorning } from '@/data/checkin';
import { hours, last7Days } from '@/data/dates';
import { useMine } from '@/data/link';
import { STATUS } from '@/data/team';
import { useDemo } from '@/data/settings';

export default function Readiness() {
  const P = usePalette();
  const sample = useDemo();
  const m = useMorning(), a = useMine();
  const own = readinessOf(m);
  const value = sample ? demo.readiness : own ?? a?.now.readiness ?? null;
  const past: (number | null)[] = a ? a.days.slice(-7).map((d) => d.readiness) : Array(7).fill(null);
  const week = sample ? demo.week.map((v) => v * 10) : [...past.slice(0, 6), own ?? past[6]];
  const days = last7Days(), load = a ? a.days.slice(-7).reduce((x, d) => x + (d.load ?? 0), 0) : 0;
  const sick = complaint(m.health);
  const flags = a?.now.flags ?? [], fc = a?.now.fc;
  return (
    <View style={{ flex: 1, backgroundColor: P.bg }}>
      <Screen>
        <GradientHero metric="readiness" height={370} />
        <TopBar title="Готовность" onGradient />
        <Spacer h={24} />
        <View style={{ gap: 12 }}>
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 6 }}>
            <Txt v="num88">{value ?? '—'}</Txt>
            <Txt v="body" white style={{ marginBottom: 8 }}>/100</Txt>
          </View>
          <Chip kind="onGradient" title={sample ? demo.readinessNote : sick ? sick.chip : value == null ? 'нужен чек-ин' : a?.now.readiness === value ? STATUS[a!.now.status] : 'по чек-ину'} />
        </View>
        <Spacer h={60} />
        {sample ? <SampleNote /> : null}
        <Txt v="h2">Почему так</Txt>
        {sample ? (
          <Glass style={{ padding: 8, marginTop: -6 }}>
            <View style={{ paddingHorizontal: 12 }}>
              <Row left={<IconTile icon="heart" metric="pulse" />} title="Пульс покоя" right={<Txt v="text">в норме</Txt>} />
              <Row left={<IconTile icon="pulse" metric="hrv" />} title="HRV" right={<Txt v="text">в норме</Txt>} />
              <Row left={<IconTile icon="moon" metric="sleep" />} title="Сон" right={<Txt v="text">{demo.sleepLong}</Txt>} last />
            </View>
          </Glass>
        ) : (
          <>
            <Glass radius={24} style={{ padding: 18, gap: 12, marginTop: -6 }}>
              {sick ? <View style={{ flexDirection: 'row', gap: 12 }}><Icon name="hand" size={20} /><View style={{ flex: 1, gap: 2 }}><Txt v="body">{healthNote(m.health).slice(COMPLAINT.length)}</Txt><Txt v="caption">{sick.text}</Txt></View></View> : null}
              {a?.now.signal ? <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}><Icon name="warn" size={20} /><Txt v="body" style={{ flex: 1 }}>{a.now.signal}</Txt></View> : null}
              {flags.map((f) => <View key={f.k} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}><Icon name="spark" size={18} /><Txt v="text" tone="ink" style={{ flex: 1 }}>{f.t}</Txt></View>)}
              {!flags.length && !sick ? <Txt v="text" tone="ink">{value == null ? 'Пройдите чек-ин — здесь появится разбор' : a ? 'Тревожных признаков нет' : 'Разбор появится, когда ответит сервер'}</Txt> : null}
            </Glass>
            {fc ? (
              <Glass radius={24} style={{ padding: 18, gap: 4 }}>
                <Txt v="caption">Прогноз на завтра</Txt>
                <Txt v="body">{`Готовность около ${Math.round(fc.value * 10)}`}</Txt>
                <Txt v="caption">{`Скорее всего, от ${Math.round(fc.lo * 10)} до ${Math.round(fc.hi * 10)}. Это расчёт модели, а не обещание`}</Txt>
              </Glass>
            ) : null}
            <Txt v="body">Ваши ответы сегодня</Txt>
            <Glass style={{ padding: 8, marginTop: -10 }}>
              <View style={{ paddingHorizontal: 12 }}>
                {QUESTIONS.map((q) => <Row key={q.key} title={q.short} right={<Txt v="text">{answerText(q, m.answers[q.key])}</Txt>} />)}
                <Row title="Часы сна" right={<Txt v="text">{m.sleepHours == null ? '—' : hours(m.sleepHours)}</Txt>} />
                <Row title="Нагрузка за 7 дней" sub="минуты × тяжесть" right={<Txt v="text">{load || '—'}</Txt>} last />
              </View>
            </Glass>
          </>
        )}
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
