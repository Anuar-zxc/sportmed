/* Регистрация: логин, пароль, согласие. Дальше — код из СМС или письма. */
import { useState } from 'react';
import { Keyboard, Linking, Pressable, View } from 'react-native';
import { Button, Glass, Screen, Segmented, Title, Toggle, TopBar, Txt } from '@/ui/kit';
import { Field, FormError } from '@/ui/form';
import { LoginField, useLogin } from '@/ui/LoginField';
import { signUp } from '@/data/auth';
import { MIN_PASSWORD, passwordProblem } from '@/data/authText';

const SITE = 'https://sportmed-eight.vercel.app';
const open = (path: string) => () => { Linking.openURL(SITE + path).catch(() => undefined); };

export default function SignUp() {
  const l = useLogin();
  const [password, setPassword] = useState('');
  const [agree, setAgree] = useState(false);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = () => {
    Keyboard.dismiss();
    const bad = !l.login ? l.wrong : passwordProblem(password, l.login) ?? (agree ? null : 'Нужно согласие на обработку персональных данных');
    if (bad || !l.login) { setErr(bad ?? l.wrong); return; }
    setErr(''); setBusy(true);
    signUp(l.login, password).then(setErr).catch(() => setErr('Не получилось. Попробуйте ещё раз')).finally(() => setBusy(false));
  };
  return (
    <Screen gap={20} footer={<View style={{ gap: 14 }}><FormError text={err} /><Button title={busy ? 'Отправляем код…' : 'Получить код'} disabled={busy} onPress={submit} /></View>}>
      <TopBar title="Новый аккаунт" />
      <Title title="Регистрация" sub="Подтвердим кодом, что номер или почта ваши" />
      <Segmented items={[{ key: 'phone', title: 'Телефон' }, { key: 'email', title: 'Почта' }]} value={l.kind} onChange={(k) => { l.setKind(k); setErr(''); }} />
      <LoginField l={l} />
      <Field label="Придумайте пароль" secret value={password} onChangeText={setPassword} hint={`Не меньше ${MIN_PASSWORD} символов. Лучше фраза из нескольких слов`} textContentType="newPassword" autoComplete="new-password" returnKeyType="done" />
      <Glass radius={20} style={{ padding: 18, gap: 10 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Txt v="text" tone="ink" style={{ flex: 1 }}>Согласен на обработку персональных данных</Txt>
          <Toggle value={agree} onChange={setAgree} label="Согласие на обработку персональных данных" />
        </View>
        <View style={{ flexDirection: 'row', gap: 20 }}>
          <Pressable accessibilityRole="link" hitSlop={10} onPress={open('/consent')}><Txt v="caption">Текст согласия</Txt></Pressable>
          <Pressable accessibilityRole="link" hitSlop={10} onPress={open('/privacy')}><Txt v="caption">Конфиденциальность</Txt></Pressable>
        </View>
      </Glass>
    </Screen>
  );
}
