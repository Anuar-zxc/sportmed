/* Дневник: прошлые дни. Ошибочную тренировку можно удалить. */
import { Alert as Dialog, Pressable, View } from 'react-native';
import { router } from 'expo-router';
import { Button, Glass, Icon, Screen, TopBar, Txt } from '@/ui/kit';
import { ScoreBadge } from '@/ui/people';
import { usePalette } from '@/ui/theme';
import { PARTICIPATION, removeTraining, wellness, type Training } from '@/data/checkin';
import { dayTitle, hours, lastDates } from '@/data/dates';
import { submitCheckin } from '@/data/link';
import { useDiary, type DiaryDay } from '@/data/diary';
import { spaced } from '@/data/steps';

function Line({ k, v }: { k: string; v: string }) {
  return <View style={{ flexDirection: 'row', gap: 12 }}><Txt v="caption" style={{ width: 96 }}>{k}</Txt><Txt v="caption" tone="ink" style={{ flex: 1 }}>{v}</Txt></View>;
}

function Day({ d }: { d: DiaryDay }) {
  const P = usePalette(), { m } = d, h = m.health, score = wellness(m);
  const pulse = [d.band?.restingHr && `покоя ${d.band.restingHr}`, d.hr && `замер ${d.hr.value}`].filter(Boolean).join(' · ');
  const drop = (t: Training) => Dialog.alert('Удалить тренировку?', `${t.type}, ${t.minutes} мин`, [{ text: 'Отмена', style: 'cancel' }, { text: 'Удалить', style: 'destructive', onPress: () => { removeTraining(d.key, t.t); if (d.key === lastDates(2)[0]) submitCheckin(); } }]);
  return (
    <Glass radius={26} style={{ padding: 18, gap: 12 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View style={{ flex: 1, gap: 2 }}><Txt v="body">{dayTitle(d.key)}</Txt><Txt v="caption">{score == null ? 'без чек-ина' : 'самочувствие из 100'}</Txt></View>
        <ScoreBadge value={score} />
      </View>
      {m.sleepHours != null ? <Line k="Сон" v={hours(m.sleepHours)} /> : null}
      {h ? <Line k="Жалобы" v={`${[...h.zones.map((z) => `${z.toLowerCase()} ${h.pain} из 10`), ...h.symptoms.map((s) => s.toLowerCase())].join(', ')}. ${PARTICIPATION.find(([x]) => x === h.part)![1]} тренироваться`} /> : null}
      {pulse ? <Line k="Пульс" v={pulse} /> : null}
      {d.spo2 ? <Line k="Кислород" v={`${d.spo2.value} %`} /> : null}
      {d.ecg?.rmssd ? <Line k="HRV по ЭКГ" v={`${d.ecg.rmssd} мс`} /> : null}
      {d.steps ? <Line k="Шаги" v={spaced(d.steps)} /> : null}
      {m.trainings.map((t) => (
        <View key={t.t} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, borderTopWidth: 1, borderTopColor: P.divider, paddingTop: 10 }}>
          <View style={{ flex: 1, gap: 2 }}><Txt v="small">{t.type}</Txt><Txt v="caption">{`${t.minutes} мин × ${t.rpe} = ${t.minutes * t.rpe}`}</Txt></View>
          <Pressable accessibilityRole="button" accessibilityLabel={`Удалить: ${t.type}, ${t.minutes} мин`} hitSlop={12} onPress={() => drop(t)}><Txt v="caption">Удалить</Txt></Pressable>
        </View>
      ))}
    </Glass>
  );
}

export default function Diary() {
  const days = useDiary();
  return (
    <Screen gap={14}>
      <TopBar title="Дневник" />
      <Button kind="secondary" icon="spark" title="Добавить тренировку" onPress={() => router.push('/training')} />
      {days.length ? days.map((d) => <Day key={d.key} d={d} />) : (
        <View style={{ alignItems: 'center', gap: 10, paddingVertical: 60 }}><Icon name="clip" size={36} /><Txt v="body">Записей пока нет</Txt><Txt v="caption">Первая появится после чек-ина</Txt></View>
      )}
    </Screen>
  );
}
