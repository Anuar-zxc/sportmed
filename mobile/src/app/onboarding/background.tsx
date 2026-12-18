/* A9b: работа в фоне. Android: снять экономию батареи и пройти шаги своей марки телефона.
 * iPhone: фоновая работа идёт через Bluetooth сама, если приложение не смахнули. */
import { useState } from 'react';
import { Platform, Pressable, View } from 'react-native';
import { router } from 'expo-router';
import * as Device from 'expo-device';
import { Button, Chip, Glass, Icon, Screen, Spacer, TopBar, Txt } from '@/ui/kit';
import { MetricFill } from '@/ui/MetricFill';
import { usePalette } from '@/ui/theme';
import { ON_GRADIENT } from '@/ui/tokens';
import { demo } from '@/data/demo';

const BRANDS: { key: string; title: string; match: RegExp; steps: string[] }[] = [
  { key: 'xiaomi', title: 'Xiaomi, Redmi, POCO', match: /xiaomi|redmi|poco/i, steps: ['Настройки → Приложения → SportMed', 'Автозапуск — включить', 'Контроль активности — нет ограничений'] },
  { key: 'samsung', title: 'Samsung', match: /samsung/i, steps: ['Настройки → Приложения → SportMed → Батарея', 'Выберите «Не ограничено»', 'Уберите SportMed из «Спящих приложений»'] },
  { key: 'huawei', title: 'Huawei, Honor', match: /huawei|honor/i, steps: ['Настройки → Батарея → Запуск приложений', 'SportMed — управлять вручную', 'Включите все три переключателя'] },
  { key: 'oppo', title: 'Realme, OPPO, OnePlus', match: /realme|oppo|oneplus/i, steps: ['Настройки → Приложения → SportMed → Батарея', 'Разрешить работу в фоне', 'Разрешить автозапуск'] },
];

async function openBatterySettings() {
  if (Platform.OS !== 'android') return;
  const IL = await import('expo-intent-launcher');
  try { await IL.startActivityAsync(IL.ActivityAction.IGNORE_BATTERY_OPTIMIZATION_SETTINGS); }
  catch { await IL.startActivityAsync(IL.ActivityAction.APPLICATION_DETAILS_SETTINGS, { data: 'package:kz.sportmed.app' }); }
}

export default function Background() {
  const P = usePalette();
  const mine = BRANDS.find((b) => b.match.test(Device.manufacturer || '')) ?? BRANDS[0];
  const [open, setOpen] = useState(mine.key);
  return (
    <Screen gap={20} footer={<Button title={Platform.OS === 'android' ? 'Разрешить работу без ограничений' : 'Понятно'} onPress={() => (Platform.OS === 'android' ? openBatterySettings() : router.back())} />}>
      <TopBar title="Работа в фоне" />
      <Txt v="title">{'Чтобы ночью\nничего не терялось'}</Txt>
      <Glass style={{ padding: 6 }}>
        {BRANDS.map((b, i) => {
          const on = b.key === open;
          return (
            <View key={b.key} style={i > 0 ? { borderTopWidth: 1, borderTopColor: P.divider } : undefined}>
              <Pressable accessibilityRole="button" accessibilityState={{ expanded: on }} onPress={() => setOpen(on ? '' : b.key)}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, paddingVertical: on ? 12 : 13, minHeight: 48 }}>
                <Txt v="body" style={{ flex: 1 }}>{b.title}</Txt>
                {b.key === mine.key && Device.manufacturer ? <Chip title="ваш телефон" /> : null}
                <Icon name={on ? 'down' : 'chev'} size={on ? 18 : 16} />
              </Pressable>
              {on ? (
                <View style={{ paddingHorizontal: 14, paddingBottom: 12, gap: 10 }}>
                  {b.steps.map((step, k) => (
                    <View key={k} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                      <View style={{ width: 22, height: 22, borderRadius: 11, backgroundColor: P.inv, alignItems: 'center', justifyContent: 'center' }}>
                        <Txt v="caption" style={{ color: P.onInv }}>{k + 1}</Txt>
                      </View>
                      <Txt v="caption" tone="ink" style={{ flex: 1 }}>{step}</Txt>
                    </View>
                  ))}
                </View>
              ) : null}
            </View>
          );
        })}
      </Glass>
      <Glass radius={22} style={{ padding: 14, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View style={{ width: 36, height: 36, borderRadius: 10, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }}>
          <MetricFill metric="readiness" radius={10} />
          <Icon name="band" size={18} color={ON_GRADIENT.text} />
        </View>
        <View style={{ flex: 1, gap: 1 }}><Txt v="caption">SportMed</Txt><Txt v="caption" tone="ink">Браслет подключён · {demo.sync}</Txt></View>
      </Glass>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Icon name="info" size={16} color={P.muted} />
        <Txt v="caption" style={{ flex: 1 }}>Это уведомление нельзя скрыть — только свернуть</Txt>
      </View>
      <Spacer />
    </Screen>
  );
}
