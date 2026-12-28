/* Забыли пароль: пришлём код, потом — новый пароль. */
import { useState } from 'react';
import { Keyboard, View } from 'react-native';
import { Button, Screen, Segmented, Title, TopBar } from '@/ui/kit';
import { FormError } from '@/ui/form';
import { LoginField, useLogin } from '@/ui/LoginField';
import { recover } from '@/data/auth';

export default function Reset() {
  const l = useLogin();
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = () => {
    Keyboard.dismiss();
    if (!l.login) { setErr(l.wrong); return; }
    setErr(''); setBusy(true);
    recover(l.login).then(setErr).catch(() => setErr('Не получилось. Попробуйте ещё раз')).finally(() => setBusy(false));
  };
  return (
    <Screen gap={20} footer={<View style={{ gap: 14 }}><FormError text={err} /><Button title={busy ? 'Отправляем код…' : 'Получить код'} disabled={busy} onPress={submit} /></View>}>
      <TopBar title="Восстановление" />
      <Title title={'Забыли\nпароль?'} sub="Пришлём код на номер или почту, с которыми вы регистрировались" />
      <Segmented items={[{ key: 'phone', title: 'Телефон' }, { key: 'email', title: 'Почта' }]} value={l.kind} onChange={(k) => { l.setKind(k); setErr(''); }} />
      <LoginField l={l} />
    </Screen>
  );
}
