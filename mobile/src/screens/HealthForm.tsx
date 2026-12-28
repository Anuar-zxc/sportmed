/* Боль и болезнь: место, сила, можно ли тренироваться. Одна форма для чек-ина и для «Что-то заболело». */
import { useState } from 'react';
import { View } from 'react-native';
import { Txt } from '@/ui/kit';
import { Alarm, Choices, Note, Pills } from '@/ui/form';
import { PARTICIPATION, RED_FLAGS, SYMPTOMS, ZONES, type Health, type Participation } from '@/data/checkin';

type Kind = 'pain' | 'ill';
const toggle = (a: string[], x: string) => (a.includes(x) ? a.filter((y) => y !== x) : [...a, x]);

export function useHealthForm(start: Health | null) {
  const [kind, setKind] = useState<Kind | null>(start ? (start.zones.length ? 'pain' : 'ill') : null);
  const [zones, setZones] = useState<string[]>(start?.zones ?? []);
  const [pain, setPain] = useState(start?.pain ?? 0);
  const [symptoms, setSymptoms] = useState<string[]>(start?.symptoms ?? []);
  const [chosen, setPart] = useState<Participation | null>(start?.part ?? null);
  const [note, setNote] = useState(start?.note ?? '');
  /* Опасный симптом: ответ «могу» не принимаем, даже если его выбрали раньше. */
  const red = kind === 'ill' && symptoms.some((x) => RED_FLAGS.includes(x));
  const part: Participation | null = red ? 'none' : chosen;
  const ready = !!part && (kind === 'pain' ? zones.length > 0 && pain > 0 : symptoms.length > 0);
  /* Чего не хватает — пишем на самой кнопке, чтобы не гадать, почему она не нажимается. */
  const action = !kind ? 'Выберите ответ' : kind === 'pain' && !zones.length ? 'Отметьте, где болит' : kind === 'pain' && !pain ? 'Отметьте силу боли' : kind === 'ill' && !symptoms.length ? 'Отметьте, что беспокоит' : !part ? 'Ответьте про тренировку' : 'Сохранить';
  const value = (): Health | null => (kind && part ? { zones: kind === 'pain' ? zones : [], pain: kind === 'pain' ? pain : 0, symptoms: kind === 'ill' ? symptoms : [], part, note: note.trim(), at: Date.now() } : null);
  return { kind, setKind, zones, setZones, pain, setPain, symptoms, setSymptoms, part, setPart, note, setNote, red, ready, action, value };
}

export function HealthForm({ form: f, onFine }: { form: ReturnType<typeof useHealthForm>; onFine?: () => void }) {
  const red = f.red;
  return (
    <>
      <Choices<Kind | 'fine'> value={f.kind} onChange={(k) => (k === 'fine' ? onFine?.() : f.setKind(k))}
        items={[...(onFine ? [{ key: 'fine' as const, title: 'Нет, всё в порядке' }] : []), { key: 'pain', title: 'Боль или травма' }, { key: 'ill', title: 'Плохое самочувствие, болезнь' }]} />
      {f.kind === 'pain' ? (
        <>
          <View style={{ gap: 10 }}><Txt v="body">Где болит?</Txt><Pills items={ZONES.map((z) => ({ key: z, title: z }))} value={f.zones} onChange={(z) => f.setZones(toggle(f.zones, z))} /></View>
          <View style={{ gap: 10 }}><Txt v="body">Насколько сильно?</Txt><Txt v="caption">1 — едва заметно, 10 — невыносимо</Txt>
            <Pills items={Array.from({ length: 10 }, (_, i) => ({ key: i + 1, title: String(i + 1) }))} value={[f.pain]} onChange={f.setPain} /></View>
        </>
      ) : null}
      {f.kind === 'ill' ? <View style={{ gap: 10 }}><Txt v="body">Что беспокоит?</Txt><Pills items={SYMPTOMS.map((z) => ({ key: z, title: z }))} value={f.symptoms} onChange={(z) => f.setSymptoms(toggle(f.symptoms, z))} /></View> : null}
      {red ? <Alarm title="Сегодня не тренируйтесь" text="Сразу скажите врачу команды. Если плохо прямо сейчас — звоните 103." /> : null}
      {f.kind ? (
        <>
          <View style={{ gap: 10 }}><Txt v="body">Можете тренироваться?</Txt><Choices items={PARTICIPATION.map(([key, title]) => ({ key, title, disabled: red && key !== 'none' }))} value={f.part} onChange={f.setPart} /></View>
          <Note label="Подробности для врача" placeholder="Когда началось, что усиливает" value={f.note} onChange={f.setNote} />
          <Txt v="caption">Тренер увидит только, можете ли вы тренироваться. Место, силу боли и симптомы — врач.</Txt>
          <Txt v="caption" tone="ink">Запись остаётся на этом телефоне. После сохранения её можно отправить врачу сообщением.</Txt>
        </>
      ) : null}
    </>
  );
}
