/* Код из СМС или письма. iPhone подставляет код из СМС сам; шесть цифр — отправляем без кнопки. */
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, TextInput, View, type TextInputInstance } from 'react-native';
import { Redirect } from 'expo-router';
import { Screen, Title, TopBar, Txt, glass } from '@/ui/kit';
import { FormError } from '@/ui/form';
import { usePalette } from '@/ui/theme';
import { getPending, resend, verify } from '@/data/auth';
import { showLogin } from '@/data/authText';

const PAUSE = 60;

export default function Code() {
  const P = usePalette();
  const [p] = useState(getPending);
  const input = useRef<TextInputInstance>(null);
  const [code, setCode] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [until, setUntil] = useState(() => Date.now() + PAUSE * 1000);
  const [left, setLeft] = useState(PAUSE);
  useEffect(() => {
    const tick = () => setLeft(Math.max(0, Math.ceil((until - Date.now()) / 1000)));
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [until]);
  if (!p) return <Redirect href="/auth" />;
  const change = (t: string) => {
    if (busy) return;
    const c = t.replace(/\D/g, '').slice(0, 6);
    setCode(c); setErr('');
    if (c.length < 6) return;
    setBusy(true);
    verify(c).then((e) => { setErr(e); if (e) setCode(''); }).catch(() => setErr('Не получилось. Попробуйте ещё раз')).finally(() => setBusy(false));
  };
  const again = () => { setErr(''); setCode(''); resend().then((e) => { setErr(e); if (!e) setUntil(Date.now() + PAUSE * 1000); }).catch(() => setErr('Не получилось. Попробуйте ещё раз')); };
  return (
    <Screen gap={20}>
      <TopBar title={p.purpose === 'signup' ? 'Подтверждение' : 'Восстановление'} />
      <Title title="Введите код" sub={`${'phone' in p.login ? 'Отправили в СМС' : 'Отправили письмом'}: ${showLogin(p.login)}`} />
      <View>
        <Pressable accessible={false} onPress={() => input.current?.focus()} style={st.row}>
          {Array.from({ length: 6 }, (_, i) => (
            <View key={i} style={[st.cell, glass(P), i === Math.min(code.length, 5) && { borderColor: P.ink, borderWidth: 1.5 }]}><Txt v="num22">{code[i] ?? ''}</Txt></View>
          ))}
        </Pressable>
        <TextInput ref={input} autoFocus value={code} onChangeText={change} keyboardType="number-pad" textContentType="oneTimeCode" autoComplete="one-time-code" accessibilityLabel="Код из шести цифр" caretHidden style={st.over} />
      </View>
      <FormError text={err} />
      {busy ? <Txt v="caption">Проверяем…</Txt> : null}
      {left > 0 ? <Txt v="caption">{`Новый код — через ${left} с`}</Txt>
        : <Pressable accessibilityRole="button" hitSlop={12} onPress={again} style={{ alignSelf: 'flex-start' }}><Txt v="small" tone="ink">Отправить код ещё раз</Txt></Pressable>}
      <Txt v="caption">{p.purpose === 'signup' ? 'Код не приходит? Возможно, аккаунт уже есть: вернитесь и войдите или восстановите пароль.' : 'Код не приходит? Проверьте, что аккаунт создан именно на этот номер или почту.'}</Txt>
    </Screen>
  );
}

const st = StyleSheet.create({
  row: { flexDirection: 'row', gap: 8 },
  cell: { flex: 1, height: 64, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  over: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, opacity: 0.02 },
});
