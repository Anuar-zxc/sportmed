/* A4: код — 6 символов. Из приглашения приходит в ссылке: sportmed://onboarding/code?code=… */
import { useRef, useState } from 'react';
import { Keyboard, Platform, Pressable, StyleSheet, TextInput, View, type TextInputInstance } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Button, Screen, Spacer, StepHeader, Title, Txt, glass } from '@/ui/kit';
import { usePalette } from '@/ui/theme';
import { DEMO_CODE, TEAM_CODES, isStaff, namesStore, updateSession, type Role } from '@/data/session';

/* Русские буквы, неотличимые от латинских, исправляем сами: на телефоне часто включена русская раскладка. */
const LOOKALIKE: Record<string, string> = { А: 'A', В: 'B', Е: 'E', К: 'K', М: 'M', Н: 'H', О: 'O', Р: 'P', С: 'C', Т: 'T', У: 'Y', Х: 'X' };

const WHO: Record<Role, [string, string]> = {
  athlete: ['Код команды', 'Его выдаёт врач или тренер'], coach: ['Код тренера', 'Его выдаёт руководитель команды'],
  doctor: ['Код врача', 'Его выдаёт руководитель команды'], psychologist: ['Код психолога', 'Его выдаёт руководитель команды'],
};

export default function Code() {
  const q = useLocalSearchParams<{ role?: Role; code?: string }>();
  const want: Role = q.role && q.role in WHO ? q.role : 'athlete';
  const P = usePalette();
  const input = useRef<TextInputInstance>(null);
  const [code, setCode] = useState(() => (q.code ?? DEMO_CODE[want]).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6));
  const [err, setErr] = useState('');
  const [touched, setTouched] = useState(false);
  const change = (t: string) => {
    const latin = t.toUpperCase().replace(/[АВЕКМНОРСТУХ]/g, (c) => LOOKALIKE[c]);
    setErr(/[А-ЯЁ]/.test(latin) ? 'Код — латинские буквы и цифры. Переключите клавиатуру' : '');
    setCode(latin.replace(/[^A-Z0-9]/g, '').slice(0, 6));
  };
  /* Демо-код подставлен заранее; при первом нажатии освобождаем поле для своего. */
  const focus = () => { if (!touched) { setTouched(true); setCode(''); } };
  const chars = code.padEnd(6, ' ').slice(0, 6).split('');
  const submit = () => {
    const role = TEAM_CODES[code];
    if (!role) { setErr('Такой код не найден. Проверьте его у врача или тренера.'); return; }
    Keyboard.dismiss(); // иначе кнопка следующего экрана съезжает вниз вместе с клавиатурой
    updateSession({ teamCode: code, role, name: namesStore.get()[role] ?? '' });
    router.push('/onboarding/team');
  };
  return (
    <Screen footer={<><Txt v="caption" style={{ textAlign: 'center' }}>{err || 'Пока нет сервера, подставлен демо-код — просто продолжайте'}</Txt><Button title="Продолжить" disabled={code.length < 6} onPress={submit} /></>}>
      <StepHeader step={1} total={isStaff(want) ? 3 : 5} />
      <Spacer h={32} />
      <Title title={WHO[want][0]} sub={WHO[want][1]} />
      <Spacer h={8} />
      <Pressable accessibilityLabel="Код команды" onPress={() => input.current?.focus()} style={st.row}>
        {chars.map((c, i) => (
          <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            {i === 3 ? <View style={[st.dash, { backgroundColor: P.inkSoft }]} /> : null}
            <View style={[st.cell, glass(P), i === Math.min(code.length, 5) && { borderColor: P.ink, borderWidth: 1.5 }]}>
              <Txt v="num22">{c.trim()}</Txt>
            </View>
          </View>
        ))}
      </Pressable>
      <TextInput ref={input} value={code} onChangeText={change} onFocus={focus}
        keyboardType={Platform.OS === 'ios' ? 'ascii-capable' : 'default'}
        autoCapitalize="characters" autoCorrect={false} style={st.hidden} accessibilityLabel="Введите код команды" />
    </Screen>
  );
}

const st = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  cell: { width: 40, height: 64, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  dash: { width: 10, height: 2 },
  hidden: { position: 'absolute', opacity: 0, width: 1, height: 1 },
});
