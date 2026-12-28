/* D2/D3: карточка спортсмена. Тренеру — готовность и нагрузка, врачу — ещё жалобы, ЭКГ и показатели браслета.
 * Чего нет в ответе сервера, показываем как «нет данных», а не нулём. */
import { useState, type ReactNode } from 'react';
import { View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Button, Chip, Glass, GradientCard, Icon, Screen, TopBar, Txt } from '@/ui/kit';
import { Alarm, Note } from '@/ui/form';
import { GradientChart } from '@/ui/charts';
import { SyncNote } from '@/ui/SyncNote';
import { usePalette } from '@/ui/theme';
import { STATUS, flagsFor, lastEcg, rhythmOf, useAthlete } from '@/data/team';
import { COMPLAINT, QUESTIONS, answerText, isRedNote } from '@/data/checkin';
import { notesStore, saveNote, verdictTitle } from '@/data/decisions';
import { dayKey, dayTitle, hhmm, hours, last7Days, weekday } from '@/data/dates';
import type { Row } from '@/data/link';
import { useSession } from '@/data/session';

function Section({ title, right, children }: { title: string; right?: string; children: ReactNode }) {
  return <View style={{ gap: 10 }}><View style={{ flexDirection: 'row', alignItems: 'center' }}><Txt v="body" style={{ flex: 1 }}>{title}</Txt>{right ? <Txt v="caption">{right}</Txt> : null}</View>{children}</View>;
}
function Line({ k, v, last }: { k: string; v: string; last?: boolean }) {
  const P = usePalette();
  return <View style={[{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48, paddingVertical: 8 }, !last && { borderBottomWidth: 1, borderBottomColor: P.divider }]}><Txt v="text" style={{ flex: 1 }}>{k}</Txt><Txt v="small" style={{ maxWidth: '62%', textAlign: 'right' }}>{v}</Txt></View>;
}
const box = { paddingHorizontal: 18, paddingVertical: 6 } as const;
const dec = (v: number, n = 1) => v.toFixed(n).replace('.', ',');

/** Столбики за неделю: готовность или нагрузка. */
function Bars({ values, max }: { values: (number | null)[]; max: number }) {
  const P = usePalette(), days = last7Days();
  return (
    <Glass radius={24} style={{ padding: 18, gap: 10 }}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8, height: 64 }}>
        {values.map((v, i) => <View key={i} style={{ flex: 1, height: v ? Math.max(8, Math.round((v / Math.max(max, 1)) * 64)) : 4, borderRadius: 6, backgroundColor: v ? (i === values.length - 1 ? P.inv : P.inkSoft) : P.track }} />)}
      </View>
      <View style={{ flexDirection: 'row', gap: 8 }}>{days.map((d, i) => <Txt key={i} v="caption" style={{ flex: 1, textAlign: 'center' }}>{d}</Txt>)}</View>
    </Glass>
  );
}

function Hero({ a }: { a: Row }) {
  const { readiness, status, fc } = a.now;
  return (
    <GradientCard metric="readiness" radius={32} style={{ padding: 20, gap: 8 }}>
      <Txt v="body" white>Готовность сегодня</Txt>
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 6 }}><Txt v="num88">{readiness ?? '—'}</Txt>{readiness == null ? null : <Txt v="body" white style={{ marginBottom: 8 }}>/100</Txt>}</View>
      <Chip kind="onGradient" title={a.today.note?.startsWith(COMPLAINT) ? (isRedNote(a.today.note) ? 'опасный симптом' : 'есть жалоба') : STATUS[status]} />
      {fc ? <Txt v="caption" white>{`Прогноз на завтра: около ${Math.round(fc.value * 10)}`}</Txt> : null}
    </GradientCard>
  );
}

function DecisionCard({ a }: { a: Row }) {
  const d = a.decision;
  if (!d) return null;
  return (
    <Glass style={{ padding: 18, flexDirection: 'row', gap: 12 }}>
      <Icon name={d.byDoctor ? 'stetho' : 'whistle'} size={20} />
      <View style={{ flex: 1, gap: 2 }}><Txt v="caption">{`${d.by} · ${hhmm(d.ts)}`}</Txt><Txt v="body">{verdictTitle(d.status, d.byDoctor)}</Txt>{d.comment ? <Txt v="caption" tone="ink">{d.comment}</Txt> : null}</View>
    </Glass>
  );
}

function Checkin({ a }: { a: Row }) {
  const t = a.today, qs = QUESTIONS.filter((q) => ['sleep', 'fatigue', 'soreness'].includes(q.key));
  const val = (k: string) => (k === 'sleep' ? t.sleep_quality : k === 'fatigue' ? t.fatigue : t.soreness);
  if (t.readiness == null && t.fatigue == null) return <Section title="Утренний чек-ин"><Txt v="text">Сегодня чек-ина не было</Txt></Section>;
  return (
    <Section title="Утренний чек-ин">
      <Glass style={box}>
        <Line k="Сколько спал" v={t.sleep_hours == null ? '—' : hours(t.sleep_hours)} />
        {qs.map((q, i) => <Line key={q.key} k={q.short} v={answerText(q, val(q.key))} last={i === qs.length - 1} />)}
      </Glass>
    </Section>
  );
}

function Load({ a }: { a: Row }) {
  const week = a.days.slice(-7).map((d) => d.load), sum = week.reduce<number>((x, y) => x + (y ?? 0), 0), { acwr, rr } = a.now;
  return (
    <Section title="Нагрузка за неделю" right={sum ? `всего ${sum}` : 'нет записей'}>
      <Bars values={week} max={Math.max(...week.map((v) => v ?? 0))} />
      <Txt v="caption">{`Минуты × тяжесть. К привычной нагрузке: ${acwr == null ? 'мало истории' : `×${dec(acwr, 2)}`}. Риск травмы: ${rr == null ? 'мало истории' : `×${dec(rr)} к среднему${rr >= 1.5 ? ' — повышен' : ''}`}. Это расчёт модели, решаете вы`}</Txt>
    </Section>
  );
}

function BandValues({ a }: { a: Row }) {
  const last = <T,>(f: (d: Row['days'][number]) => T | null | undefined) => { for (let i = a.days.length - 1; i >= a.days.length - 7; i--) { const v = a.days[i] && f(a.days[i]); if (v != null) return v; } return null; };
  const rhr = last((d) => d.rhr), base = last((d) => d.rhrBase), temp = last((d) => d.temp), ox = last((d) => d.band?.day?.nightSpo2), steps = last((d) => d.band?.day?.steps);
  const pulse = a.days.slice(-7).filter((d) => d.rhr != null);
  if (rhr == null && temp == null && ox == null && steps == null) return <Section title="Браслет"><Txt v="text">За неделю данных с браслета нет</Txt></Section>;
  return (
    <Section title="Браслет" right="последнее за неделю">
      {pulse.length > 1 ? <GradientCard metric="pulse" radius={28} style={{ padding: 16, gap: 10 }}><Txt v="caption" white>Пульс покоя</Txt><GradientChart values={pulse.map((d) => d.rhr!)} days={pulse.map((d) => weekday(dayKey(d.date)))} height={70} /></GradientCard> : null}
      <Glass style={box}>
        <Line k="Пульс покоя" v={rhr == null ? 'нет данных' : `${rhr} уд/мин${base == null ? '' : `, норма ${base}`}`} />
        <Line k="Температура ночью" v={temp == null ? 'нет данных' : `${temp > 0 ? '+' : ''}${dec(temp)} °C к норме`} />
        <Line k="SpO2 ночью" v={ox == null ? 'нет данных' : `${ox} %`} />
        <Line k="Шаги" v={steps == null ? 'нет данных' : String(steps)} last />
      </Glass>
    </Section>
  );
}

function EcgCard({ a }: { a: Row }) {
  const P = usePalette(), e = lastEcg(a), rhythm = rhythmOf(e?.ecg);
  return (
    <Section title="ЭКГ" right={e ? `${dayTitle(dayKey(e.date)).toLowerCase()}${e.ts ? `, ${hhmm(e.ts)}` : ''}` : undefined}>
      {e ? (
        <>
          <GradientCard metric="ecg" radius={28} style={{ padding: 18, flexDirection: 'row', flexWrap: 'wrap', rowGap: 12 }}>
            {([['Пульс', e.ecg.hr], ['QT', e.ecg.qt], ['QRS', e.ecg.qrs], ['RMSSD', e.ecg.rmssd], ['SDNN', e.ecg.sdnn]] as [string, number | undefined][]).map(([k, v]) => <View key={k} style={{ width: '33%' }}><Txt v="caption" white>{k}</Txt><Txt v="num22" white>{v || '—'}</Txt></View>)}
          </GradientCard>
          {rhythm ? <Glass radius={24} style={{ padding: 16, gap: 6, borderColor: P.ink, borderWidth: 1.5 }}><View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}><Icon name="warn" size={18} /><Txt v="body" style={{ flex: 1 }}>{`Отметка ритма, ${rhythm} — не диагноз`}</Txt></View><Txt v="caption" tone="ink">Её поставил браслет. Алгоритм производителя никем не проверен, данные могут быть неточными</Txt></Glass> : null}
        </>
      ) : <Txt v="text">Записей пока нет</Txt>}
    </Section>
  );
}

function Private({ role, id }: { role: string; id: string }) {
  const saved = notesStore.use()[`${role}:${id}`];
  const [text, setText] = useState(saved?.text ?? '');
  const dirty = text.trim() !== (saved?.text ?? '');
  return (
    <Section title="Мои заметки" right={saved && !dirty ? 'сохранено' : undefined}>
      <Note label="Только на этом телефоне" placeholder="Что обсудили, что проверить" value={text} onChange={setText} />
      {dirty ? <Button kind="secondary" title="Сохранить заметку" onPress={() => saveNote(role, id, text)} /> : null}
    </Section>
  );
}

export default function AthleteCard() {
  const { role } = useSession();
  const { id } = useLocalSearchParams<{ id: string }>();
  const a = useAthlete(id);
  if (!a) return <Screen gap={20}><TopBar title="Спортсмен" /><SyncNote staff /><Txt v="text">Данных нет: спортсмена убрали из состава или нет связи</Txt></Screen>;
  const flags = flagsFor(a, role), doctor = role === 'doctor', note = a.today.note;
  /* Жалоба показана ниже целиком — в списке сигналов её не повторяем. */
  const shown = flags.filter((f) => !note?.endsWith(f.text));
  const locked = !doctor && a.decision?.byDoctor;
  return (
    <Screen gap={20} footer={locked ? <Txt v="caption" style={{ textAlign: 'center' }}>Решение на сегодня принял врач. Изменить его может только врач</Txt> : <Button title={a.decision ? 'Изменить решение' : 'Решение на сегодня'} onPress={() => router.push(`/decision/${a.id}`)} />}>
      <TopBar title={a.name} />
      <SyncNote staff />
      {doctor && isRedNote(note) ? <Alarm title={note!.slice(COMPLAINT.length)} text="Осмотрите спортсмена до любой нагрузки" /> : null}
      {shown.length ? <Glass radius={24} style={{ padding: 18, gap: 12 }}>{shown.map((f) => <View key={f.text} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}><Icon name={f.icon} size={18} /><Txt v={f.level === 1 ? 'text' : 'small'} tone="ink" style={{ flex: 1 }}>{f.text}</Txt></View>)}</Glass> : null}
      <Hero a={a} />
      <DecisionCard a={a} />
      {doctor && note && !isRedNote(note) ? <Section title="Спортсмен написал"><Glass style={{ padding: 18 }}><Txt v="text" tone="ink">{note}</Txt></Glass></Section> : null}
      {doctor ? <EcgCard a={a} /> : null}
      <Checkin a={a} />
      <Section title="Готовность за неделю"><Bars values={a.days.slice(-7).map((d) => d.readiness)} max={100} /></Section>
      <Load a={a} />
      <BandValues a={a} />
      <Private role={role} id={a.id} />
    </Screen>
  );
}
