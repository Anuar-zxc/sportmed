/* После тренировки: сколько длилась и насколько была тяжёлой. Нагрузка = минуты × тяжесть. */
import { useState } from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import { Button, Screen, Segmented, Title, TopBar, Txt } from '@/ui/kit';
import { Pills, Stepper } from '@/ui/form';
import { lastDates } from '@/data/dates';
import { RPE_TEXT, TRAINING_TYPES, addTraining } from '@/data/checkin';

export default function TrainingScreen() {
  const [was, now] = lastDates(2);
  const [day, setDay] = useState(now);
  const [type, setType] = useState(TRAINING_TYPES[0]);
  const [minutes, setMinutes] = useState(90);
  const [rpe, setRpe] = useState<number | null>(null);
  const save = () => { if (rpe == null) return; addTraining({ t: Date.now(), type, minutes, rpe }, day); if (router.canGoBack()) router.back(); else router.replace('/'); };
  return (
    <Screen gap={20} footer={<>
      <Txt v="caption" style={{ textAlign: 'center' }}>{rpe == null ? 'Лучше всего — примерно через полчаса после тренировки' : `Нагрузка ${minutes * rpe} = ${minutes} мин × ${rpe}`}</Txt>
      <Button title="Сохранить" disabled={rpe == null} onPress={save} />
    </>}>
      <TopBar title="После тренировки" />
      <Title title="Как прошло?" />
      <Segmented items={[{ key: now, title: 'Сегодня' }, { key: was, title: 'Вчера' }]} value={day} onChange={setDay} />
      <Pills items={TRAINING_TYPES.map((t) => ({ key: t, title: t }))} value={[type]} onChange={setType} />
      <Stepper label="минут" text={String(minutes)} onMinus={() => setMinutes(Math.max(5, minutes - 5))} onPlus={() => setMinutes(Math.min(360, minutes + 5))} />
      <View style={{ gap: 10 }}>
        <Txt v="body">Насколько тяжело в целом?</Txt>
        <Txt v="caption">{rpe == null ? '0 — отдых, 10 — на пределе' : `${rpe} — ${RPE_TEXT[rpe].toLowerCase()}`}</Txt>
        <Pills items={RPE_TEXT.map((_, i) => ({ key: i, title: String(i) }))} value={rpe == null ? [] : [rpe]} onChange={setRpe} />
      </View>
    </Screen>
  );
}
