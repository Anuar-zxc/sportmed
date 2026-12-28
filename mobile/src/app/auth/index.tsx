/* Вход: телефон или почта с паролем, Google, Apple. Пока сервера нет — можно продолжить без аккаунта. */
import { useEffect, useState } from 'react';
import { Keyboard, Pressable, View } from 'react-native';
import { router } from 'expo-router';
import { Button, SampleNote, Screen, Segmented, Title, TopBar, Txt } from '@/ui/kit';
import { Field, FormError } from '@/ui/form';
import { LoginField, useLogin } from '@/ui/LoginField';
import { usePalette } from '@/ui/theme';
import { authReady, loadMethods, oauth, signIn } from '@/data/auth';
import type { Methods } from '@/data/authApi';

export default function SignIn() {
  const P = usePalette();
  const l = useLogin();
  const [password, setPassword] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState('');
  const [m, setM] = useState<Methods | null>(null);
  useEffect(() => { loadMethods().then(setM); }, []);
  const run = (what: string, f: () => Promise<string>) => {
    if (busy) return;
    setErr(''); setBusy(what);
    f().then(setErr).catch(() => setErr('Не получилось. Попробуйте ещё раз')).finally(() => setBusy(''));
  };
  const submit = () => {
    Keyboard.dismiss();
    if (!l.login) { setErr(l.wrong); return; }
    if (!password) { setErr('Введите пароль'); return; }
    const login = l.login;
    run('in', () => signIn(login, password));
  };
  const both = !m || (m.phone && m.email);
  useEffect(() => { if (m && !both) l.setKind(m.email ? 'email' : 'phone'); }, [m, both]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Screen gap={20} footer={authReady ? undefined : <Button title="Продолжить без аккаунта" onPress={() => router.push('/onboarding/role')} />}>
      <TopBar title="Вход" />
      <Title title={'Войдите\nв SportMed'} />
      {authReady ? null : <SampleNote text="Сервер аккаунтов ещё не подключён, вход пока не работает. Записи остаются на этом телефоне." />}
      {both ? <Segmented items={[{ key: 'phone', title: 'Телефон' }, { key: 'email', title: 'Почта' }]} value={l.kind} onChange={(k) => { l.setKind(k); setErr(''); }} /> : null}
      <LoginField l={l} />
      <Field label="Пароль" secret value={password} onChangeText={setPassword} placeholder="Ваш пароль" textContentType="password" autoComplete="current-password" returnKeyType="go" onSubmitEditing={submit} />
      <FormError text={err} />
      <Button kind={authReady ? 'primary' : 'secondary'} title={busy === 'in' ? 'Входим…' : 'Войти'} disabled={!!busy} onPress={submit} />
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <Pressable accessibilityRole="link" hitSlop={12} onPress={() => router.push('/auth/reset')}><Txt v="small">Забыли пароль?</Txt></Pressable>
        {m?.signup === false ? null : <Pressable accessibilityRole="link" hitSlop={12} onPress={() => router.push('/auth/signup')}><Txt v="small" tone="ink">Создать аккаунт</Txt></Pressable>}
      </View>
      {m?.google || m?.apple ? (
        <View style={{ gap: 12 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <View style={{ flex: 1, height: 1, backgroundColor: P.divider }} /><Txt v="caption">или</Txt><View style={{ flex: 1, height: 1, backgroundColor: P.divider }} />
          </View>
          {m.google ? <Button kind="secondary" title={busy === 'google' ? 'Открываем Google…' : 'Войти через Google'} disabled={!!busy} onPress={() => run('google', () => oauth('google'))} /> : null}
          {m.apple ? <Button kind="secondary" title={busy === 'apple' ? 'Открываем Apple…' : 'Войти с Apple'} disabled={!!busy} onPress={() => run('apple', () => oauth('apple'))} /> : null}
        </View>
      ) : null}
    </Screen>
  );
}
