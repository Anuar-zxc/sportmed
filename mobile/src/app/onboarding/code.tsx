/* A4: код для входа — 6 символов, один телефон. Роль, команду и имя сообщает сервер.
 * Из приглашения приходит в ссылке: sportmed://onboarding/code?code=… */
import { useRef, useState } from 'react';
import { Keyboard, Platform, Pressable, StyleSheet, TextInput, View, type TextInputInstance } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Button, Glass, Screen, Spacer, StepHeader, Title, Txt, glass } from '@/ui/kit';
import { FormError } from '@/ui/form';
import { usePalette } from '@/ui/theme';
import { connect, useLink } from '@/data/link';

/* Русские буквы, неотличимые от латинских, исправляем сами: на телефоне часто включена русская раскладка. */
const LOOKALIKE: Record<string, string> = { А: 'A', В: 'B', Е: 'E', К: 'K', М: 'M', Н: 'H', Р: 'P', С: 'C', Т: 'T', У: 'Y', Х: 'X' };

export default function Code() {
  const q = useLocalSearchParams<{ code?: string }>();
  const P = usePalette();
  const { notice } = useLink();
  const input = useRef<TextInputInstance>(null);
  const [code, setCode] = useState(() => (q.code ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6));
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const change = (t: string) => {
    const latin = t.toUpperCase().replace(/[АВЕКМНРСТУХ]/g, (c) => LOOKALIKE[c]);
    setErr(/[А-ЯЁ]/.test(latin) ? 'В коде латинские буквы и цифры. Переключите клавиатуру' : '');
    setCode(latin.replace(/[^A-Z0-9]/g, '').slice(0, 6));
  };
  const chars = code.padEnd(6, ' ').slice(0, 6).split('');
  const submit = () => {
    Keyboard.dismiss(); // иначе кнопка следующего экрана съезжает вниз вместе с клавиатурой
    setErr(''); setBusy(true);
    connect(code).then((e) => { if (e === '') router.push('/onboarding/team'); else if (e) setErr(e); setCode(e ? code : ''); }).finally(() => setBusy(false));
  };
  return (
    <Screen footer={<><FormError text={err} /><Button title={busy ? 'Проверяем…' : 'Продолжить'} disabled={code.length < 6 || busy} onPress={submit} /></>}>
      <StepHeader step={1} total={5} />
      <Spacer h={notice ? 8 : 24} />
      {notice ? <Glass radius={22} style={{ padding: 16 }}><Txt v="text" tone="ink">{notice}</Txt></Glass> : null}
      <Title title="Код для входа" sub="Он подключает один телефон" />
      <Pressable accessibilityLabel="Код для входа" onPress={() => input.current?.focus()} style={st.row}>
        {chars.map((c, i) => (
          <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            {i === 3 ? <View style={[st.dash, { backgroundColor: P.inkSoft }]} /> : null}
            <View style={[st.cell, glass(P), i === Math.min(code.length, 5) && { borderColor: P.ink, borderWidth: 1.5 }]}>
              <Txt v="num22">{c.trim()}</Txt>
            </View>
          </View>
        ))}
      </Pressable>
      <TextInput ref={input} value={code} onChangeText={change} editable={!busy}
        keyboardType={Platform.OS === 'ios' ? 'ascii-capable' : 'default'}
        autoCapitalize="characters" autoCorrect={false} style={st.hidden} accessibilityLabel="Введите код для входа" />
      <Glass radius={24} style={{ padding: 18, gap: 12 }}>
        <View style={{ gap: 2 }}><Txt v="small">Спортсмену</Txt><Txt v="caption">Код выдаёт врач или тренер. Действует 72 часа</Txt></View>
        <View style={{ height: 1, backgroundColor: P.divider }} />
        <View style={{ gap: 2 }}><Txt v="small">Врачу и тренеру</Txt><Txt v="caption">Возьмите код сами в кабинете на сайте: меню профиля → «Приложение на телефоне». Действует 10 минут</Txt></View>
      </Glass>
    </Screen>
  );
}

const st = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  cell: { width: 40, height: 64, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  dash: { width: 10, height: 2 },
  hidden: { position: 'absolute', opacity: 0, width: 1, height: 1 },
});
