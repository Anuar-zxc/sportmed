/* B3–B3.6: утренний чек-ин. Один вопрос — одно нажатие: ответ сам ведёт дальше.
 * Последний шаг — боль и болезнь; если жалоб нет, это тоже одно нажатие. */
import { useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { Button, Screen, Spacer, StepHeader, Txt } from '@/ui/kit';
import { Choices, Stepper } from '@/ui/form';
import { HealthForm, useHealthForm } from '@/screens/HealthForm';
import { QUESTIONS, TOTAL_STEPS, getMorning, updateMorning } from '@/data/checkin';
import { hours } from '@/data/dates';

function Question({ n }: { n: number }) {
  const q = QUESTIONS[n - 1];
  const [val, setVal] = useState<number | undefined>(getMorning().answers[q.key]);
  const [sleep, setSleep] = useState(getMorning().sleepHours ?? 8);
  const go = (v: number) => {
    setVal(v);
    updateMorning({ answers: { ...getMorning().answers, [q.key]: v }, ...(q.key === 'sleep' ? { sleepHours: sleep } : {}) });
    router.push(`/checkin/${n + 1}`);
  };
  const shift = (d: number) => { const h = Math.min(14, Math.max(0, sleep + d)); setSleep(h); if (val) updateMorning({ sleepHours: h }); };
  return (
    <Screen gap={18} footer={val ? <Button title="Далее" onPress={() => go(val)} /> : undefined}>
      <StepHeader step={n} total={TOTAL_STEPS} />
      <Spacer h={12} />
      <Txt v="title">{q.title}</Txt>
      {q.key === 'sleep' ? <Stepper label="часов сна" text={hours(sleep)} onMinus={() => shift(-0.5)} onPlus={() => shift(0.5)} /> : null}
      <Choices items={q.options.map(([key, title]) => ({ key, title }))} value={val} onChange={go} />
    </Screen>
  );
}

function Health() {
  const form = useHealthForm(getMorning().health);
  const finish = (health = form.value()) => { updateMorning({ health, checkinAt: Date.now() }); router.replace('/checkin/done'); };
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
  return n < TOTAL_STEPS ? <Question key={n} n={n} /> : <Health />;
}
