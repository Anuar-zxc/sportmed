/* B3–B3.6: чек-ин, шесть шагов. Последний — вчерашняя тренировка. */
import { useState } from 'react';
import { TextInput, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Button, Glass, GradientCard, Icon, Scale, Screen, Spacer, StepHeader, Txt } from '@/ui/kit';
import { usePalette } from '@/ui/theme';
import { ON_GRADIENT, T } from '@/ui/tokens';
import { QUESTIONS, TOTAL_STEPS, answers, training } from '@/data/checkin';
import { demo } from '@/data/demo';

function Field({ label, value, onChange, suffix }: { label: string; value: string; onChange: (v: string) => void; suffix?: string }) {
  const P = usePalette();
  return (
    <View style={{ gap: 8 }}>
      <Txt v="caption">{label}</Txt>
      <Glass radius={20} style={{ height: 58, paddingHorizontal: 18, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <TextInput value={value} onChangeText={(t) => onChange(t.replace(/[^0-9]/g, '').slice(0, 3))} keyboardType="number-pad" accessibilityLabel={label}
          style={[T.num22, { color: P.ink, width: Math.max(1, value.length) * 17 + 6, padding: 0 }]} />
        {suffix ? <Txt v="body">{suffix}</Txt> : null}
      </Glass>
    </View>
  );
}

export default function CheckinStep() {
  const { step } = useLocalSearchParams<{ step: string }>();
  const n = Math.max(1, Math.min(TOTAL_STEPS, parseInt(step || '1', 10) || 1));
  const q = QUESTIONS[n - 1];
  const [val, setVal] = useState<number | undefined>(q ? answers[q.key] : undefined);
  const [min, setMin] = useState(training.minutes);
  const [load, setLoad] = useState(training.load);
  const next = () => {
    if (q && val) answers[q.key] = val;
    if (n < TOTAL_STEPS) router.push(`/checkin/${n + 1}`);
    else { training.minutes = min; training.load = load; router.replace('/checkin/done'); }
  };
  return (
    <Screen footer={<Button title={n < TOTAL_STEPS ? 'Далее' : 'Отправить'} disabled={q ? !val : !min || !load} onPress={next} />}>
      <StepHeader step={n} total={TOTAL_STEPS} />
      <Spacer h={40} />
      {q ? (
        <>
          <Txt v="title">{q.title}</Txt>
          {q.key === 'sleep' ? (
            <GradientCard metric="sleep" radius={20} style={{ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 12, paddingLeft: 14, paddingRight: 16 }}>
              <Icon name="moon" size={16} color={ON_GRADIENT.text} />
              <Txt v="caption" white>По браслету: {demo.sleepLong} · поправить</Txt>
            </GradientCard>
          ) : null}
          <Spacer />
          <Scale value={val} onChange={setVal} left={q.left} right={q.right} />
          <Spacer />
        </>
      ) : (
        <>
          <Txt v="title">{'Вчерашняя\nтренировка'}</Txt>
          <Spacer h={96} />
          <Field label="Длительность" value={min} onChange={setMin} suffix="мин" />
          <Field label="Тяжесть, 1–10" value={load} onChange={(v) => setLoad(String(Math.min(10, Number(v) || 0) || ''))} />
        </>
      )}
    </Screen>
  );
}
