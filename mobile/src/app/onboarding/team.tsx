/* A5: команда найдена — остаётся назвать себя. Этот же экран открывается из профиля, чтобы сменить имя. */
import { useEffect, useState } from 'react';
import { Keyboard, TextInput, View } from 'react-native';
import { router } from 'expo-router';
import { Button, Chip, Glass, Icon, Screen, Spacer, StepHeader, Toggle, TopBar, Txt } from '@/ui/kit';
import { MetricFill } from '@/ui/MetricFill';
import { usePalette } from '@/ui/theme';
import { ON_GRADIENT, T } from '@/ui/tokens';
import { lockAvailable, setLock } from '@/data/lock';
import { settingsStore } from '@/data/settings';
import { ROLE_TITLES, isStaff, namesStore, teamTitle, updateSession, useSession } from '@/data/session';

export default function Team() {
  const P = usePalette();
  const s = useSession();
  const [name, setName] = useState(s.name);
  const { lock } = settingsStore.use();
  const [canLock, setCanLock] = useState<boolean | null>(null);
  useEffect(() => { lockAvailable().then(setCanLock); }, []);
  const clean = name.trim().replace(/\s+/g, ' ');
  const save = () => {
    Keyboard.dismiss();
    updateSession({ name: clean });
    namesStore.set({ ...namesStore.get(), [s.role]: clean });
    if (!s.onboarded) router.push(isStaff(s.role) ? '/onboarding/rules' : '/onboarding/consent');
    else if (router.canGoBack()) router.back();
    else router.replace('/');
  };
  return (
    <Screen footer={<Button title={s.onboarded ? 'Сохранить' : 'Это я'} disabled={clean.length < 2} onPress={save} />}>
      {s.onboarded ? <TopBar title="Ваше имя" /> : <StepHeader step={isStaff(s.role) ? 2 : 1} total={isStaff(s.role) ? 3 : 5} />}
      <Spacer h={24} />
      <View style={{ alignItems: 'center', gap: 16 }}>
        <View style={{ width: 96, height: 96, borderRadius: 48, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
          <MetricFill metric="readiness" radius={48} />
          <Icon name="team" size={42} color={ON_GRADIENT.text} />
        </View>
        <Txt v="h2" style={{ textAlign: 'center' }}>{teamTitle(s)}</Txt>
        <Chip title={`Вы — ${ROLE_TITLES[s.role]}`} style={{ alignSelf: 'center' }} />
      </View>
      <View style={{ gap: 8 }}>
        <Txt v="caption">Имя и фамилия</Txt>
        <Glass radius={20} style={{ height: 58, paddingHorizontal: 18, justifyContent: 'center' }}>
          <TextInput value={name} onChangeText={(t) => setName(t.slice(0, 60))} placeholder="Например, Айдар Сериков" placeholderTextColor={P.muted} autoCapitalize="words" autoCorrect={false}
            autoComplete="name" textContentType="name" returnKeyType="done" onSubmitEditing={() => { if (clean.length >= 2) save(); }} accessibilityLabel="Имя и фамилия" style={[T.body, { color: P.ink, height: 56, padding: 0 }]} />
        </Glass>
      </View>
      {s.onboarded || canLock == null ? null : (
        <Glass radius={20} style={{ padding: 18, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Icon name="lock" size={20} />
          <View style={{ flex: 1, gap: 2 }}>
            <Txt v="body">Вход по Face ID</Txt>
            <Txt v="caption">{canLock ? 'Или по код-паролю телефона. Посторонний данные не откроет' : 'Сначала включите код-пароль в настройках телефона'}</Txt>
          </View>
          {canLock ? <Toggle value={lock} onChange={(v) => { setLock(v).catch(() => undefined); }} label="Вход по Face ID" /> : null}
        </Glass>
      )}
      <Spacer />
    </Screen>
  );
}
