/* D2/D3: карточка спортсмена. Содержимое собрано под роль: тренер решает про тренировку, врач —
 * про здоровье и допуск, психолог — про состояние. Чужие разделы не показываем вовсе. */
import { useState, type ReactNode } from 'react';
import { View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Button, Chip, Glass, GradientCard, Icon, IconTile, SampleNote, Screen, TopBar, Txt } from '@/ui/kit';
import { Alarm, Note } from '@/ui/form';
import { GradientChart } from '@/ui/charts';
import { usePalette } from '@/ui/theme';
import { flagsFor, useAthlete, type Athlete } from '@/data/team';
import { PARTICIPATION, QUESTIONS, answerText, isRed, wellnessNote } from '@/data/checkin';
import { coachTitle, contactsStore, doctorTitle, notesStore, saveNote, useVerdicts } from '@/data/decisions';
import { WEEKLY, WEEKLY_OPTIONS, weeklyScore } from '@/data/weekly';
import { hhmm, hours, last7Days } from '@/data/dates';
import { useSession } from '@/data/session';

function Section({ title, right, children }: { title: string; right?: string; children: ReactNode }) {
  return <View style={{ gap: 10 }}><View style={{ flexDirection: 'row', alignItems: 'center' }}><Txt v="body" style={{ flex: 1 }}>{title}</Txt>{right ? <Txt v="caption">{right}</Txt> : null}</View>{children}</View>;
}
function Line({ k, v, last }: { k: string; v: string; last?: boolean }) {
  const P = usePalette();
  return <View style={[{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48, paddingVertical: 8 }, !last && { borderBottomWidth: 1, borderBottomColor: P.divider }]}><Txt v="text" style={{ flex: 1 }}>{k}</Txt><Txt v="small" style={{ maxWidth: '62%', textAlign: 'right' }}>{v}</Txt></View>;
}
const box = { paddingHorizontal: 18, paddingVertical: 6 } as const;

/** Столбики за неделю: самочувствие или нагрузка. */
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

function Answers({ a, keys }: { a: Athlete; keys: string[] }) {
  const qs = QUESTIONS.filter((q) => keys.includes(q.key));
  return (
    <Glass style={box}>
      <Line k="Сколько спит" v={a.sleepHours == null ? '—' : hours(a.sleepHours)} />
      {qs.map((q, i) => <Line key={q.key} k={q.short} v={answerText(q, a.answers[q.key])} last={i === qs.length - 1} />)}
    </Glass>
  );
}

function Hero({ a }: { a: Athlete }) {
  return (
    <GradientCard metric="readiness" radius={32} style={{ padding: 20, gap: 8 }}>
      <Txt v="body" white>{a.local ? 'Самочувствие сегодня' : 'Готовность сегодня'}</Txt>
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 6 }}><Txt v="num88">{a.score ?? '—'}</Txt>{a.score == null ? null : <Txt v="body" white style={{ marginBottom: 8 }}>/100</Txt>}</View>
      <Chip kind="onGradient" title={a.score == null ? 'нет данных' : a.local ? wellnessNote(a.score) : a.score < 60 ? 'Ниже обычного' : 'В норме'} />
    </GradientCard>
  );
}

function Verdicts({ id }: { id: string }) {
  const v = useVerdicts(id);
  if (!v.coach && !v.doctor) return null;
  return (
    <Glass style={{ padding: 18, gap: 14 }}>
      {v.doctor ? <View style={{ flexDirection: 'row', gap: 12 }}><Icon name="stetho" size={20} /><View style={{ flex: 1, gap: 2 }}><Txt v="caption">Врач</Txt><Txt v="body">{doctorTitle(v.doctor)}</Txt>{v.doctor.comment ? <Txt v="caption" tone="ink">{v.doctor.comment}</Txt> : null}</View></View> : null}
      {v.coach ? <View style={{ flexDirection: 'row', gap: 12 }}><Icon name="whistle" size={20} /><View style={{ flex: 1, gap: 2 }}><Txt v="caption">Тренер · сегодня, {hhmm(v.coach.at)}</Txt><Txt v="body">{coachTitle(v.coach)}</Txt>{v.coach.comment ? <Txt v="caption" tone="ink">{v.coach.comment}</Txt> : null}</View></View> : null}
    </Glass>
  );
}

function Private({ role, id }: { role: string; id: string }) {
  const saved = notesStore.use()[`${role}:${id}`];
  const [text, setText] = useState(saved?.text ?? '');
  const dirty = text.trim() !== (saved?.text ?? '');
  return (
    <Section title="Мои заметки" right={saved && !dirty ? 'сохранено' : undefined}>
      <Note label="Видите только вы" placeholder="Что обсудили, что проверить" value={text} onChange={setText} />
      {dirty ? <Button kind="secondary" title="Сохранить заметку" onPress={() => saveNote(role, id, text)} /> : null}
    </Section>
  );
}

function CoachView({ a }: { a: Athlete }) {
  const load = a.load.reduce((x, y) => x + y, 0);
  const h = a.health;
  return (
    <>
      <Hero a={a} />
      {h && h.part !== 'full' ? <Alarm title={h.part === 'none' ? 'Не может тренироваться' : 'Может тренироваться частично'} text="Так ответил спортсмен. Подробности — у врача" /> : null}
      <Verdicts id={a.id} />
      <Section title="Самочувствие за неделю"><Bars values={a.week} max={100} /></Section>
      <Section title="Нагрузка за неделю" right={load ? `всего ${load}` : 'нет записей'}><Bars values={a.load} max={Math.max(...a.load)} /><Txt v="caption">Минуты × тяжесть по словам спортсмена</Txt></Section>
    </>
  );
}

function DoctorView({ a }: { a: Athlete }) {
  const P = usePalette(), h = a.health, e = a.ecg;
  return (
    <>
      {isRed(h) ? <Alarm title={h!.symptoms.join(', ')} text="Осмотрите спортсмена до любой нагрузки" /> : null}
      <Verdicts id={a.id} />
      <Section title="Жалобы">
        {h ? (
          <Glass style={box}>
            {h.zones.length ? <Line k="Где болит" v={h.zones.join(', ')} /> : null}
            {h.zones.length ? <Line k="Сила боли" v={`${h.pain} из 10`} /> : null}
            {h.symptoms.length ? <Line k="Симптомы" v={h.symptoms.join(', ')} /> : null}
            <Line k="Тренироваться" v={PARTICIPATION.find(([k]) => k === h.part)![1]} last={!h.note} />
            {h.note ? <Line k="Своими словами" v={h.note} last /> : null}
          </Glass>
        ) : <Txt v="text">Сегодня жалоб нет</Txt>}
      </Section>
      <Section title="ЭКГ" right={e?.when}>
        {e ? (
          <>
            <GradientCard metric="ecg" radius={28} style={{ padding: 18, flexDirection: 'row', flexWrap: 'wrap', rowGap: 12 }}>
              {([['Пульс', e.hr], ['QT', e.qt], ['QRS', e.qrs], ['RMSSD', e.rmssd], ['SDNN', e.sdnn]] as [string, number | undefined][]).map(([k, v]) => <View key={k} style={{ width: '33%' }}><Txt v="caption" white>{k}</Txt><Txt v="num22" white>{v ?? '—'}</Txt></View>)}
            </GradientCard>
            {e.flagged ? <Glass radius={24} style={{ padding: 16, gap: 6, borderColor: P.ink, borderWidth: 1.5 }}><View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}><Icon name="warn" size={18} /><Txt v="body">Отметка ритма — не диагноз</Txt></View><Txt v="caption" tone="ink">Её поставил браслет. Алгоритм производителя никем не проверен</Txt></Glass> : null}
          </>
        ) : <Txt v="text">Записей пока нет</Txt>}
      </Section>
      {a.pulse ? <Section title="Пульс покоя"><GradientCard metric="pulse" radius={28} style={{ padding: 16, gap: 10 }}><GradientChart values={a.pulse.days} days={last7Days()} height={70} /></GradientCard></Section> : null}
      <Section title="Утренний чек-ин" right={a.synced}><Answers a={a} keys={['sleep', 'fatigue', 'soreness']} /></Section>
      <Private role="doctor" id={a.id} />
    </>
  );
}

function PsyView({ a }: { a: Athlete }) {
  const s = weeklyScore(a.weekly), contacted = contactsStore.use()[a.id];
  const done = !!contacted && contacted >= (a.weekly?.at ?? 0);
  return (
    <>
      {a.weekly?.talk ? (
        <Glass style={{ padding: 18, gap: 14 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}><IconTile icon="brain" metric="hrv" size={44} /><View style={{ flex: 1, gap: 2 }}><Txt v="body">Просит о разговоре</Txt><Txt v="caption">{done ? `Вы связались · ${hhmm(contacted)}` : 'Тренер об этом не знает'}</Txt></View></View>
          {done ? null : <Button title="Отметить: связались" onPress={() => contactsStore.set({ ...contactsStore.get(), [a.id]: Date.now() })} />}
        </Glass>
      ) : null}
      <Section title="Состояние сегодня" right={a.synced}><Answers a={a} keys={['mood', 'stress', 'fatigue', 'sleep']} /></Section>
      <Section title="Неделя" right={s == null ? undefined : `${s} из 100`}>
        {a.weekly ? <Glass style={box}>{WEEKLY.map((q, i) => <Line key={q.short} k={q.title} v={WEEKLY_OPTIONS.find(([x]) => x === a.weekly!.answers[i])?.[1] ?? '—'} last={i === WEEKLY.length - 1} />)}</Glass> : <Txt v="text">Недельный опрос не заполнен</Txt>}
      </Section>
      <Section title="Самочувствие по дням"><Bars values={a.week} max={100} /></Section>
      <Private role="psychologist" id={a.id} />
      <Txt v="caption">Опрос — повод поговорить, а не диагноз.</Txt>
    </>
  );
}

export default function AthleteCard() {
  const { role } = useSession();
  const { id } = useLocalSearchParams<{ id: string }>();
  const a = useAthlete(id), v = useVerdicts(a.id);
  const flags = flagsFor(a, role);
  const act = role === 'coach' ? (v.coach ? 'Изменить решение' : 'Принять решение') : role === 'doctor' ? (v.doctor ? 'Изменить допуск' : 'Поставить допуск') : null;
  return (
    <Screen gap={20} footer={act ? <Button title={act} onPress={() => router.push(`/decision/${a.id}`)} /> : undefined}>
      <TopBar title={a.name} />
      {a.local ? null : <SampleNote text="Спортсмен-пример" />}
      {flags.length ? <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{flags.map((f) => <Chip key={f.text} kind={f.level >= 2 ? 'attention' : 'neutral'} title={f.text} />)}</View> : null}
      {role === 'doctor' ? <DoctorView a={a} /> : role === 'psychologist' ? <PsyView a={a} /> : <CoachView a={a} />}
    </Screen>
  );
}
