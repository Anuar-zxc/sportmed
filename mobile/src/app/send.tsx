/* Сводка штабу: видно ровно тот текст, который уйдёт. Отправляет сам спортсмен через своё приложение. */
import { useState } from 'react';
import { Alert as Dialog, Share } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { Button, Glass, Screen, Segmented, Title, TopBar, Txt } from '@/ui/kit';
import { Alarm } from '@/ui/form';
import { isRed, useMorning } from '@/data/checkin';
import { useSession } from '@/data/session';
import { STAFF_TO, useSummary, type Staff } from '@/data/summary';

const ITEMS = (Object.keys(STAFF_TO) as Staff[]).map((key) => ({ key, title: STAFF_TO[key] }));

export default function Send() {
  const p = useLocalSearchParams<{ to?: string }>();
  const [to, setTo] = useState<Staff>(p.to && p.to in STAFF_TO ? (p.to as Staff) : 'coach');
  const text = useSummary(to, useSession().name);
  const red = isRed(useMorning().health);
  const send = () => { Share.share({ message: text }).catch(() => Dialog.alert('Не получилось', 'Попробуйте ещё раз')); };
  return (
    <Screen gap={18} footer={<>
      <Txt v="caption" style={{ textAlign: 'center' }}>Отправляйте в личный чат, не в общую группу</Txt>
      <Button title={`Отправить ${STAFF_TO[to].toLowerCase()}`} onPress={send} />
    </>}>
      <TopBar title="Сводка" />
      <Title title="Кому отправить?" />
      <Segmented items={ITEMS} value={to} onChange={setTo} />
      {red ? <Alarm title="Позвоните врачу" text="Не ждите ответа на сообщение. Если плохо прямо сейчас — звоните 103." /> : null}
      <Glass radius={24} style={{ padding: 18 }}><Txt v="text" tone="ink">{text}</Txt></Glass>
    </Screen>
  );
}
