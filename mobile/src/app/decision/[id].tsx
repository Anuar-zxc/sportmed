/* D4: решение на сегодня. Одно на спортсмена: решение врача главнее, тренер его не меняет — это проверяет сервер. */
import { useState } from 'react';
import { Keyboard, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Button, Screen, TopBar, Txt } from '@/ui/kit';
import { Choices, FormError, Note } from '@/ui/form';
import { ScoreBadge } from '@/ui/people';
import { useAthlete } from '@/data/team';
import { useSession } from '@/data/session';
import { decideToday } from '@/data/link';
import { COACH_OPTIONS, DOCTOR_OPTIONS } from '@/data/decisions';
import type { Verdict } from '@/data/server';

export default function DecisionScreen() {
  const doctor = useSession().role === 'doctor';
  const { id } = useLocalSearchParams<{ id: string }>();
  const a = useAthlete(id), was = a?.decision;
  const [key, setKey] = useState<Verdict | null>(was?.status ?? null);
  const [comment, setComment] = useState(was?.comment ?? '');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const needText = doctor && key === 'light' && !comment.trim();
  const back = () => (router.canGoBack() ? router.back() : router.replace('/'));
  const send = (status: Verdict | null) => {
    Keyboard.dismiss(); setErr(''); setBusy(true);
    decideToday(id, status, status ? comment : '').then((e) => { if (e) setErr(e); else back(); }).finally(() => setBusy(false));
  };
  return (
    <Screen gap={16} footer={<>
      <FormError text={err} />
      <Txt v="caption" style={{ textAlign: 'center' }}>Спортсмен увидит это в приложении, штаб — в кабинете</Txt>
      <Button title={busy ? 'Сохраняем…' : 'Сохранить'} disabled={!key || needText || busy} onPress={() => send(key)} />
      {was ? <Button kind="secondary" title="Отменить решение" disabled={busy} onPress={() => send(null)} /> : null}
    </>}>
      <TopBar title="Решение на сегодня" />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}><ScoreBadge value={a?.now.readiness ?? null} size={44} /><Txt v="body">{a?.name ?? ''}</Txt></View>
      <Txt v="title">{doctor ? 'Допускаете?' : 'Что делаем?'}</Txt>
      <Choices<Verdict> items={doctor ? DOCTOR_OPTIONS : COACH_OPTIONS} value={key} onChange={setKey} />
      <Note label={doctor ? 'Комментарий — без диагноза' : 'Комментарий'} placeholder={doctor ? 'Например: без прыжков до пятницы' : 'Например: заменить бег на велосипед'} value={comment} onChange={(t) => setComment(t.slice(0, 300))} />
      {needText ? <Txt v="caption">Напишите, чего избегать: спортсмен и тренер увидят этот текст</Txt> : null}
    </Screen>
  );
}
