/* A5: телефон подключён — проверяем, что код не чужой. Имя и роль прислал сервер, исправляют их в кабинете. */
import { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import { Redirect, router } from 'expo-router';
import { Button, Chip, Glass, Icon, Screen, Spacer, StepHeader, Toggle, Txt } from '@/ui/kit';
import { MetricFill } from '@/ui/MetricFill';
import { ON_GRADIENT } from '@/ui/tokens';
import { myBand } from '@/band/auto';
import { lockAvailable, setLock } from '@/data/lock';
import { consentsOf, disconnect, rolesOf, useLink } from '@/data/link';
import { settingsStore } from '@/data/settings';
import { ROLE_TITLES, isStaff, teamTitle, updateSession, useSession } from '@/data/session';

export default function Team() {
  const s = useSession(), { me, teamId } = useLink(), staff = isStaff(s.role), c = consentsOf(me);
  const { lock } = settingsStore.use();
  const [canLock, setCanLock] = useState<boolean | null>(null);
  useEffect(() => { lockAvailable().then(setCanLock); }, []);
  if (!me) return <Redirect href="/onboarding/code" />;
  const next = () => {
    if (staff) router.push('/onboarding/rules');
    else if (!(c.personal && c.health)) router.push('/onboarding/consent');
    else if (myBand.get().id) { updateSession({ onboarded: true }); router.replace('/'); } // этот телефон уже знакомили
    else router.push('/onboarding/access');
  };
  const wrong = () => { disconnect().then(() => router.replace('/onboarding/code')); };
  return (
    <Screen footer={<Button title="Это я" onPress={next} />}>
      <StepHeader step={staff ? 2 : 1} total={staff ? 3 : 5} onBack={wrong} />
      <Spacer h={24} />
      <View style={{ alignItems: 'center', gap: 16 }}>
        <View style={{ width: 96, height: 96, borderRadius: 48, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
          <MetricFill metric="readiness" radius={48} />
          <Icon name="team" size={42} color={ON_GRADIENT.text} />
        </View>
        <Txt v="h2" style={{ textAlign: 'center' }}>{s.name}</Txt>
        <Txt v="text" style={{ textAlign: 'center' }}>{teamTitle(s)}</Txt>
        <Chip title={`Вы — ${rolesOf(me, teamId).map((r) => ROLE_TITLES[r]).join(' и ')}`} style={{ alignSelf: 'center' }} />
      </View>
      {canLock == null ? null : (
        <Glass radius={20} style={{ padding: 18, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Icon name="lock" size={20} />
          <View style={{ flex: 1, gap: 2 }}>
            <Txt v="body">Вход по Face ID</Txt>
            <Txt v="caption">{canLock ? 'Или по код-паролю телефона. Посторонний данные не откроет' : 'Сначала включите код-пароль в настройках телефона'}</Txt>
          </View>
          {canLock ? <Toggle value={lock} onChange={(v) => { setLock(v).catch(() => undefined); }} label="Вход по Face ID" /> : null}
        </Glass>
      )}
      <Pressable accessibilityRole="button" hitSlop={12} onPress={wrong} style={{ alignSelf: 'center' }}><Txt v="small">Это не я</Txt></Pressable>
      <Spacer />
    </Screen>
  );
}
