/* B3–B3.6: утренний чек-ин. Один вопрос — одно нажатие. Ничего не подставляем заранее: ответы попадают
 * в карту спортсмена. Первый вопрос — готовность: на нём построены оценка и прогноз. */
import { useState } from 'react';
import { View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Button, Screen, Spacer, StepHeader, Txt } from '@/ui/kit';
import { Choices, Pills, Stepper } from '@/ui/form';
import { HealthForm, useHealthForm } from '@/screens/HealthForm';
import { QUESTIONS, RPE_TEXT, TOTAL_STEPS, addTraining, dayOf, dayTraining, getMorning, journalStore, updateMorning } from '@/data/checkin';
import { hours, lastDates } from '@/data/dates';
import { submitCheckin } from '@/data/link';

const next = (n: number) => router.push(`/checkin/${n + 1}`);
const TEN = Array.from({ length: 11 }, (_, i) => ({ key: i, title: String(i) }));

function Ready() {
  const [val, setVal] = useState(getMorning().readiness);
  const go = (v: number) => { setVal(v); updateMorning({ readiness: v }); next(1); };
  return (
    <Screen gap={18} footer={val != null ? <Button title="Далее" onPress={() => next(1)} /> : undefined}>
      <StepHeader step={1} total={TOTAL_STEPS} />
      <Spacer h={12} />
      <Txt v="title">{'Насколько вы готовы\nк нагрузке?'}</Txt>
      <Txt v="caption">0 — совсем не готов, 10 — готов полностью</Txt>
      <Pills items={TEN} value={val == null ? [] : [val]} onChange={go} />
    </Screen>
  );
}

function Question({ n }: { n: number }) {
  const q = QUESTIONS[n - 2];
  const withHours = q.key === 'sleep';
  const [val, setVal] = useState<number | undefined>(getMorning().answers[q.key]);
  const [sleep, setSleep] = useState(getMorning().sleepHours);
  const pick = (v: number) => {
    setVal(v);
    updateMorning({ answers: { ...getMorning().answers, [q.key]: v } });
    if (!withHours || sleep != null) next(n);
  };
  const shift = (d: number) => { const h = sleep == null ? 8 : Math.min(14, Math.max(0, sleep + d)); setSleep(h); updateMorning({ sleepHours: h }); };
  return (
    <Screen gap={18} footer={val ? <Button title={withHours && sleep == null ? 'Укажите часы сна' : 'Далее'} disabled={withHours && sleep == null} onPress={() => next(n)} /> : undefined}>
      <StepHeader step={n} total={TOTAL_STEPS} />
      <Spacer h={12} />
      <Txt v="title">{q.title}</Txt>
      {withHours ? <Stepper label={sleep == null ? 'часов сна: нажмите + или −' : 'часов сна'} text={sleep == null ? '—' : hours(sleep)} onMinus={() => shift(-0.5)} onPlus={() => shift(0.5)} /> : null}
      <Choices items={q.options.map(([key, title]) => ({ key, title }))} value={val} onChange={pick} />
    </Screen>
  );
}

/** Вчерашняя тренировка. Если её уже записали, спрашивать нечего; день отдыха — тоже ответ. */
function Yesterday({ n }: { n: number }) {
  const was = lastDates(2)[0];
  const done = dayTraining(dayOf(journalStore.use(), was).trainings);
  const [kind, setKind] = useState<'rest' | 'yes' | null>(getMorning().rested ? 'rest' : null);
  const [minutes, setMinutes] = useState<number | null>(null);
  const [rpe, setRpe] = useState<number | null>(null);
  const rest = () => { setKind('rest'); updateMorning({ rested: true }); next(n); };
  const yes = () => { setKind('yes'); updateMorning({ rested: false }); };
  const save = () => { if (minutes && rpe != null) { addTraining({ t: Date.now(), type: 'Тренировка', minutes, rpe }, was); updateMorning({ rested: false }); next(n); } };
  const skip = () => { updateMorning({ rested: false }); next(n); };
  const shift = (d: number) => setMinutes(minutes == null ? 60 : Math.min(360, Math.max(5, minutes + d)));
  if (done) {
    return (
      <Screen gap={18} footer={<Button title="Далее" onPress={skip} />}>
        <StepHeader step={n} total={TOTAL_STEPS} />
        <Spacer h={12} />
        <Txt v="title">{'Вчерашняя тренировка\nзаписана'}</Txt>
        <Txt v="text">{`${done.minutes} мин, тяжесть ${String(done.rpe).replace('.', ',')} из 10. Исправить можно в дневнике`}</Txt>
      </Screen>
    );
  }
  return (
    <Screen gap={18} footer={<>
      {kind === 'yes' ? <Button title={minutes == null ? 'Укажите минуты' : rpe == null ? 'Отметьте тяжесть' : 'Далее'} disabled={minutes == null || rpe == null} onPress={save} /> : kind === 'rest' ? <Button title="Далее" onPress={rest} /> : null}
      {kind === 'rest' ? null : <Button kind="secondary" title="Не помню" onPress={skip} />}
    </>}>
      <StepHeader step={n} total={TOTAL_STEPS} />
      <Spacer h={12} />
      <Txt v="title">{'Вчера была\nтренировка?'}</Txt>
      <Choices<'rest' | 'yes'> items={[{ key: 'rest', title: 'Нет, день отдыха' }, { key: 'yes', title: 'Да, была' }]} value={kind} onChange={(k) => (k === 'rest' ? rest() : yes())} />
      {kind === 'yes' ? (
        <>
          <Stepper label={minutes == null ? 'минут: нажмите + или −' : 'минут всего'} text={minutes == null ? '—' : String(minutes)} onMinus={() => shift(-5)} onPlus={() => shift(5)} />
          <View style={{ gap: 10 }}>
            <Txt v="body">Насколько тяжело в целом?</Txt>
            <Txt v="caption">{rpe == null ? '1 — очень легко, 10 — на пределе' : `${rpe} — ${RPE_TEXT[rpe].toLowerCase()}`}</Txt>
            <Pills items={TEN.slice(1)} value={rpe == null ? [] : [rpe]} onChange={setRpe} />
          </View>
        </>
      ) : null}
    </Screen>
  );
}

function Health() {
  const form = useHealthForm(getMorning().health);
  const finish = (health = form.value()) => { updateMorning({ health, checkinAt: Date.now() }); submitCheckin(); router.replace('/checkin/done'); };
  return (
    <Screen gap={18} footer={form.kind ? <Button title={form.action} disabled={!form.ready} onPress={() => finish()} /> : undefined}>
      <StepHeader step={TOTAL_STEPS} total={TOTAL_STEPS} />
      <Spacer h={12} />
      <Txt v="title">Что-то болит?</Txt>
      <HealthForm form={form} onFine={() => finish(null)} />
    </Screen>
  );
}

export default function CheckinStep() {
  const { step } = useLocalSearchParams<{ step: string }>();
  const n = Math.max(1, Math.min(TOTAL_STEPS, parseInt(step || '1', 10) || 1));
  return n === 1 ? <Ready /> : n < TOTAL_STEPS - 1 ? <Question key={n} n={n} /> : n === TOTAL_STEPS - 1 ? <Yesterday n={n} /> : <Health />;
}
