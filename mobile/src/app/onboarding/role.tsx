/* Кто входит. От роли зависит длина пути: спортсмену нужны согласия и браслет, штабу — только код и имя. */
import { Pressable, View } from 'react-native';
import { router } from 'expo-router';
import { accountStore, signOut } from '@/data/auth';
import { Glass, Icon, IconTile, Screen, Spacer, Title, TopBar, Txt } from '@/ui/kit';
import type { Role } from '@/data/session';
import type { IconName } from '@/ui/icons';
import type { MetricKey } from '@/ui/tokens';

const ROLES: [Role, IconName, MetricKey, string, string][] = [
  ['athlete', 'pulse', 'pulse', 'Спортсмен', 'Самочувствие, браслет, ЭКГ'],
  ['coach', 'whistle', 'readiness', 'Тренер', 'Кто готов и какая нагрузка'],
  ['doctor', 'stetho', 'ecg', 'Врач', 'Жалобы, ЭКГ, допуск'],
  ['psychologist', 'brain', 'hrv', 'Психолог', 'Настроение, стресс, просьбы о разговоре'],
];

export default function RolePick() {
  const me = accountStore.use();
  const leave = () => { signOut().catch(() => undefined); router.replace('/auth'); };
  return (
    <Screen gap={12}>
      <TopBar title="Роль" />
      <Spacer h={12} />
      <Title title="Кто вы?" />
      <Spacer h={4} />
      {ROLES.map(([role, icon, metric, title, sub]) => (
        <Pressable key={role} accessibilityRole="button" accessibilityLabel={title} onPress={() => router.push(`/onboarding/code?role=${role}`)}>
          <Glass radius={26} style={{ padding: 16, flexDirection: 'row', alignItems: 'center', gap: 16 }}>
            <IconTile icon={icon} metric={metric} size={56} radius={19} />
            <View style={{ flex: 1, gap: 3 }}><Txt v="body">{title}</Txt><Txt v="caption">{sub}</Txt></View>
            <Icon name="chev" size={18} />
          </Glass>
        </Pressable>
      ))}
      {me.id ? <Pressable accessibilityRole="button" hitSlop={12} onPress={leave} style={{ alignSelf: 'center', marginTop: 12 }}><Txt v="small">Войти в другой аккаунт</Txt></Pressable> : null}
    </Screen>
  );
}
