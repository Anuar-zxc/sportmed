/* A4: код команды — 6 символов, выдаёт врач или тренер. */
import { useRef, useState } from 'react';
import { Pressable, StyleSheet, TextInput, View, type TextInputInstance } from 'react-native';
import { router } from 'expo-router';
import { Button, Screen, Spacer, StepHeader, Title, Txt, glass } from '@/ui/kit';
import { usePalette } from '@/ui/theme';
import { TEAM_CODES, updateSession } from '@/data/session';

export default function Code() {
  const P = usePalette();
  const input = useRef<TextInputInstance>(null);
  const [code, setCode] = useState('K74Q2M');
  const [err, setErr] = useState('');
  const chars = code.padEnd(6, ' ').slice(0, 6).split('');
  const submit = () => {
    const role = TEAM_CODES[code];
    if (!role) { setErr('Такой код не найден. Проверьте его у врача или тренера.'); return; }
    updateSession({ teamCode: code, role });
    router.push('/onboarding/team');
  };
  return (
    <Screen footer={<><Txt v="caption" style={{ textAlign: 'center' }}>{err || 'Нет кода? Спросите врача или тренера'}</Txt><Button title="Продолжить" disabled={code.length < 6} onPress={submit} /></>}>
      <StepHeader step={1} total={5} />
      <Spacer h={32} />
      <Title title="Код команды" sub="Его выдаёт врач или тренер" />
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
      <TextInput ref={input} value={code} onChangeText={(t) => { setErr(''); setCode(t.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6)); }}
        autoCapitalize="characters" autoCorrect={false} maxLength={6} style={st.hidden} accessibilityLabel="Введите код команды" />
    </Screen>
  );
}

const st = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  cell: { width: 40, height: 64, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  dash: { width: 10, height: 2 },
  hidden: { position: 'absolute', opacity: 0, width: 1, height: 1 },
});
