/* D4: решение тренера на сегодня или допуск врача. Допуск главнее решения. */
import { useState } from 'react';
import { Keyboard, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Button, Screen, TopBar, Txt } from '@/ui/kit';
import { Alarm, Choices, Note } from '@/ui/form';
import { ScoreBadge } from '@/ui/people';
import { useAthlete } from '@/data/team';
import { useSession } from '@/data/session';
import { COACH_OPTIONS, DOCTOR_OPTIONS, doctorTitle, getVerdicts, saveVerdict, type CoachKey, type DoctorKey } from '@/data/decisions';

export default function DecisionScreen() {
  const doctor = useSession().role === 'doctor';
  const { id } = useLocalSearchParams<{ id: string }>();
  const a = useAthlete(id);
  const was = getVerdicts(a.id), mine = doctor ? was.doctor : was.coach, ban = !doctor && was.doctor?.key === 'stop';
  const [key, setKey] = useState<CoachKey | DoctorKey | null>(mine && !(ban && (mine.key === 'ok' || mine.key === 'light')) ? mine.key : null);
  const [comment, setComment] = useState(mine?.comment ?? '');
  const needText = doctor && key === 'limit' && !comment.trim();
  const save = () => {
    if (!key) return;
    Keyboard.dismiss();
    saveVerdict(a.id, doctor ? 'doctor' : 'coach', key, comment);
    if (router.canGoBack()) router.back(); else router.replace(`/athlete/${a.id}`);
  };
  const items = doctor ? DOCTOR_OPTIONS : COACH_OPTIONS.map((o) => ({ ...o, disabled: ban && (o.key === 'ok' || o.key === 'light') }));
  return (
    <Screen gap={16} footer={<>
      <Txt v="caption" style={{ textAlign: 'center' }}>{a.local ? 'Спортсмен увидит это на главном экране' : 'Пока хранится на этом телефоне'}</Txt>
      <Button title="Сохранить" disabled={!key || needText} onPress={save} />
    </>}>
      <TopBar title={doctor ? 'Допуск' : 'Решение на сегодня'} />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}><ScoreBadge value={a.score} size={44} /><Txt v="body">{a.name}</Txt></View>
      {!doctor && was.doctor && was.doctor.key !== 'clear' ? <Alarm title={`Врач: ${doctorTitle(was.doctor)!.toLowerCase()}`} text={was.doctor.comment || 'Снять запрет может только врач'} /> : null}
      <Txt v="title">{doctor ? 'Допускаете?' : 'Что делаем?'}</Txt>
      <Choices<CoachKey | DoctorKey> items={items} value={key} onChange={setKey} />
      <Note label={doctor ? 'Комментарий тренеру — без диагноза' : 'Комментарий'} placeholder={doctor ? 'Например: без прыжков до пятницы' : 'Например: заменить бег на велосипед'} value={comment} onChange={setComment} />
      {needText ? <Txt v="caption">Напишите, чего избегать, — тренер увидит этот текст</Txt> : null}
    </Screen>
  );
}
