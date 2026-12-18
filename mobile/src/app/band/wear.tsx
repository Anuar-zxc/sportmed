/* C3.3: как носить браслет. */
import { View } from 'react-native';
import { router } from 'expo-router';
import { Button, Glass, IconTile, Screen, TopBar, Txt } from '@/ui/kit';
import type { IconName } from '@/ui/icons';
import type { MetricKey } from '@/ui/tokens';

const TIPS: [IconName, MetricKey, string, string][] = [
  ['band', 'readiness', 'Плотно, на палец выше косточки', 'Свободный браслет даёт пропуски пульса и неверный HRV'],
  ['battery', 'temp', 'Заряжайте днём', 'Ночью браслет должен быть на руке — главные замеры идут во сне'],
  ['waves', 'sleep', 'Защита 5 ATM', 'Душ и бассейн — можно. Сауну и горячую воду лучше пропустить'],
];

export default function Wear() {
  return (
    <Screen gap={16} footer={<Button title="Понятно" onPress={() => router.back()} />}>
      <TopBar title="Браслет" />
      <Txt v="title">Как носить</Txt>
      {TIPS.map(([icon, metric, t, sub]) => (
        <Glass key={t} radius={26} style={{ padding: 18, flexDirection: 'row', gap: 16 }}>
          <IconTile icon={icon} metric={metric} size={56} radius={19} />
          <View style={{ flex: 1, gap: 4 }}><Txt v="body">{t}</Txt><Txt v="caption">{sub}</Txt></View>
        </Glass>
      ))}
    </Screen>
  );
}
