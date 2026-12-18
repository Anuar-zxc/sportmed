/* C4 «Профиль». Здесь же — выбор темы: как в системе, светлая или тёмная. */
import { useState, type ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import { router } from 'expo-router';
import { Glass, Icon, Screen, Txt } from '@/ui/kit';
import { MetricFill } from '@/ui/MetricFill';
import { THEME_TITLES, useTheme, type ThemePref } from '@/ui/theme';
import type { IconName } from '@/ui/icons';
import { ROLE_TITLES, resetSession, useSession } from '@/data/session';
import { demo } from '@/data/demo';

function Item({ icon, title, value, onPress, last, children }: { icon: IconName; title: string; value?: string; onPress?: () => void; last?: boolean; children?: ReactNode }) {
  const { palette: P } = useTheme();
  return (
    <View style={!last ? { borderBottomWidth: 1, borderBottomColor: P.divider } : undefined}>
      <Pressable accessibilityRole="button" onPress={onPress} style={{ flexDirection: 'row', alignItems: 'center', gap: 14, padding: 12, minHeight: 60 }}>
        <View style={{ width: 36, height: 36, borderRadius: 12, backgroundColor: P.chip, alignItems: 'center', justifyContent: 'center' }}><Icon name={icon} size={18} /></View>
        <Txt v="body" style={{ flex: 1 }}>{title}</Txt>
        {value ? <Txt v="caption">{value}</Txt> : null}
        <Icon name="chev" size={16} />
      </Pressable>
      {children}
    </View>
  );
}

export default function ProfileScreen() {
  const { palette: P, pref, setPref } = useTheme();
  const s = useSession();
  const [themeOpen, setThemeOpen] = useState(false);
  const consents = Object.values(s.consents).filter(Boolean).length;
  const role = ROLE_TITLES[s.role];
  return (
    <Screen padBottom={120} gap={20}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16 }}>
        <View style={{ width: 72, height: 72, borderRadius: 36, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', boxShadow: P.shadowLift }}>
          <MetricFill metric="hrv" radius={36} />
          <Txt v="h2" white>{demo.athlete.initials}</Txt>
        </View>
        <View style={{ flex: 1, gap: 4 }}>
          <Txt v="h2">{demo.athlete.name}</Txt>
          <Txt v="caption">{role[0].toUpperCase() + role.slice(1)} · {demo.athlete.team}</Txt>
        </View>
      </View>
      <View style={{ height: 4 }} />
      <Glass style={{ padding: 8 }}>
        <Item icon="bell" title="Утренний чек-ин" value={s.morningTime} />
        <Item icon="team" title="Кто видит мои данные" onPress={() => router.push('/onboarding/access')} />
        <Item icon="shield" title="Согласия" value={`${consents} из 3`} onPress={() => router.push('/onboarding/consent')} />
        <Item icon="download" title="Скачать мои данные" last />
      </Glass>
      <Glass style={{ padding: 8 }}>
        <Item icon="globe" title="Язык" value="Русский" />
        <Item icon="sun" title="Тема" value={THEME_TITLES[pref]} onPress={() => setThemeOpen(!themeOpen)} last>
          {themeOpen ? (
            <View style={{ flexDirection: 'row', gap: 6, paddingHorizontal: 12, paddingBottom: 12 }} accessibilityRole="radiogroup">
              {(['system', 'light', 'dark'] as ThemePref[]).map((k) => {
                const on = k === pref;
                return (
                  <Pressable key={k} accessibilityRole="radio" accessibilityState={{ checked: on }} onPress={() => setPref(k)}
                    style={{ flex: 1, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? P.inv : P.chip }}>
                    <Txt v="caption" style={{ color: on ? P.onInv : P.ink }}>{THEME_TITLES[k]}</Txt>
                  </Pressable>
                );
              })}
            </View>
          ) : null}
        </Item>
      </Glass>
      <Glass style={{ padding: 8 }}>
        <Item icon="logout" title="Выйти из аккаунта" last onPress={() => { resetSession(); router.replace('/onboarding'); }} />
      </Glass>
      <Txt v="caption" style={{ marginLeft: 4 }}>Удалить аккаунт и данные</Txt>
    </Screen>
  );
}
