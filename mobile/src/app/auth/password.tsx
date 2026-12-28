/* Новый пароль — после кода восстановления или смены из профиля. */
import { useState } from 'react';
import { Keyboard, View } from 'react-native';
import { Redirect } from 'expo-router';
import { Button, Screen, Title, TopBar } from '@/ui/kit';
import { Field, FormError } from '@/ui/form';
import { getPending, setPassword } from '@/data/auth';
import { MIN_PASSWORD, passwordProblem } from '@/data/authText';

export default function NewPassword() {
  const [p] = useState(getPending);
  const [password, setText] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  if (!p) return <Redirect href="/auth" />;
  const submit = () => {
    Keyboard.dismiss();
    const bad = passwordProblem(password, p.login);
    if (bad) { setErr(bad); return; }
    setErr(''); setBusy(true);
    setPassword(password).then(setErr).catch(() => setErr('Не получилось. Попробуйте ещё раз')).finally(() => setBusy(false));
  };
  return (
    <Screen gap={20} footer={<View style={{ gap: 14 }}><FormError text={err} /><Button title={busy ? 'Сохраняем…' : 'Сохранить и войти'} disabled={busy} onPress={submit} /></View>}>
      <TopBar title="Новый пароль" />
      <Title title={'Придумайте\nновый пароль'} />
      <Field label="Новый пароль" secret autoFocus value={password} onChangeText={setText} hint={`Не меньше ${MIN_PASSWORD} символов. На других телефонах придётся войти заново`} textContentType="newPassword" autoComplete="new-password" returnKeyType="done" onSubmitEditing={submit} />
    </Screen>
  );
}
