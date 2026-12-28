/* A7: кто видит данные спортсмена. */
import { View } from 'react-native';
import { router } from 'expo-router';
import { Button, Glass, IconTile, Screen, Spacer, StepHeader, Title, TopBar, Txt } from '@/ui/kit';
import { isStaff, useSession } from '@/data/session';
import type { IconName } from '@/ui/icons';
import type { MetricKey } from '@/ui/tokens';

const WHO: [IconName, MetricKey, string, string][] = [
  ['stetho', 'ecg', 'Врач команды', 'Всё, кроме ответов о стрессе и настроении'],
  ['whistle', 'readiness', 'Тренер', 'Готовность, сон, усталость, боль, нагрузку и браслет. Не видит стресс, настроение и ваш комментарий'],
  ['brain', 'hrv', 'Психолог', 'Все ответы чек-ина и браслет. Не видит нагрузку'],
  ['shield', 'steps', 'Администратор', 'Заполнен ли чек-ин и какие согласия вы дали'],
];

export default function Access() {
  const s = useSession();
  const next = () => {
    if (s.onboarded) { if (router.canGoBack()) router.back(); else router.replace('/'); return; }
    router.push(isStaff(s.role) ? '/onboarding/done' : '/onboarding/pair');
  };
  return (
    <Screen footer={<Button title="Понятно" onPress={next} />}>
      {s.onboarded ? <TopBar title="Доступ к данным" /> : <StepHeader step={3} total={5} />}
      <Spacer h={32} />
      <Title title={'Кто видит\nваши данные'} />
      <View style={{ gap: 12 }}>
        {WHO.map(([icon, metric, t, sub]) => (
          <Glass key={t} radius={26} style={{ padding: 16, flexDirection: 'row', alignItems: 'center', gap: 16 }}>
            <IconTile icon={icon} metric={metric} size={56} radius={19} />
            <View style={{ flex: 1, gap: 3 }}><Txt v="body">{t}</Txt><Txt v="caption">{sub}</Txt></View>
          </Glass>
        ))}
      </View>
      <Txt v="caption">Оценки риска заболеваний, которые браслет присылает после ЭКГ, видит только врач.</Txt>
    </Screen>
  );
}
