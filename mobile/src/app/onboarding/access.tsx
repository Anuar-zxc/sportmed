/* A7: кто видит данные спортсмена. */
import { View } from 'react-native';
import { router } from 'expo-router';
import { Button, Glass, IconTile, Screen, Spacer, StepHeader, Title, Txt } from '@/ui/kit';
import { isStaff, useSession } from '@/data/session';
import type { IconName } from '@/ui/icons';
import type { MetricKey } from '@/ui/tokens';

const WHO: [IconName, MetricKey, string, string][] = [
  ['stetho', 'ecg', 'Врач команды', 'Всё, включая ЭКГ'],
  ['whistle', 'readiness', 'Тренер', 'Готовность и нагрузку'],
  ['brain', 'hrv', 'Психолог', 'Самочувствие и сон'],
];

export default function Access() {
  const s = useSession();
  return (
    <Screen footer={<Button title="Понятно" onPress={() => router.push(isStaff(s.role) ? '/onboarding/done' : '/onboarding/pair')} />}>
      <StepHeader step={3} total={5} />
      <Spacer h={32} />
      <Title title={'Кто видит\nваши данные'} />
      <View style={{ gap: 12 }}>
        {WHO.map(([icon, metric, t, sub]) => (
          <Glass key={t} radius={26} style={{ padding: 16, flexDirection: 'row', alignItems: 'center', gap: 16 }}>
            <IconTile icon={icon} metric={metric} size={56} radius={19} />
            <View style={{ flex: 1, gap: 3 }}><Txt v="body">{t}</Txt><Txt v="text">{sub}</Txt></View>
          </Glass>
        ))}
      </View>
    </Screen>
  );
}
