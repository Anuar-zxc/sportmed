/* Раз в неделю — для психолога: шесть вопросов и просьба о разговоре. */
import { useState } from 'react';
import { Linking, Pressable, View } from 'react-native';
import { router } from 'expo-router';
import { Button, Glass, Screen, Spacer, StepHeader, Toggle, Txt } from '@/ui/kit';
import { Choices } from '@/ui/form';
import { WEEKLY, WEEKLY_OPTIONS, saveWeekly, useWeekly } from '@/data/weekly';

/* Номера проверены 28.12.2026: 111 — государственный контакт-центр по вопросам семьи и детей, 150 — телефон доверия для детей и молодёжи. */
const HELP: [string, string][] = [['112', 'если есть угроза жизни'], ['111', 'контакт-центр: семья, женщины, дети'], ['150', 'телефон доверия для детей и молодёжи']];

export default function WeeklyScreen() {
  const now = useWeekly();
  const [answers, setAnswers] = useState<number[]>([]);
  const [talk, setTalk] = useState(now?.talk ?? false);
  const n = answers.length, last = n === WEEKLY.length;
  const back = () => { if (n) setAnswers(answers.slice(0, -1)); else if (router.canGoBack()) router.back(); else router.replace('/'); };
  if (last) {
    return (
      <Screen gap={18} footer={<Button title="Готово" onPress={() => { saveWeekly(answers, talk); if (talk) router.replace('/send?to=psychologist'); else if (router.canGoBack()) router.back(); else router.replace('/'); }} />}>
        <StepHeader step={WEEKLY.length} total={WEEKLY.length} onBack={back} />
        <Spacer h={12} />
        <Txt v="title">{'Хотите поговорить\nс психологом?'}</Txt>
        <Glass style={{ padding: 20, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <View style={{ flex: 1, gap: 2 }}><Txt v="body">Да, хочу поговорить</Txt><Txt v="caption">Тренер этого не увидит</Txt></View>
          <Toggle value={talk} onChange={setTalk} label="Хочу поговорить с психологом" />
        </Glass>
        <Glass style={{ padding: 20, gap: 14 }}>
          <Txt v="body">Если тяжело прямо сейчас</Txt>
          {HELP.map(([num, text]) => (
            <Pressable key={num} accessibilityRole="link" accessibilityLabel={`Позвонить ${num}`} onPress={() => Linking.openURL(`tel:${num}`).catch(() => undefined)} style={{ flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 32 }}>
              <Txt v="num22" style={{ width: 62 }}>{num}</Txt><Txt v="caption" style={{ flex: 1 }}>{text}</Txt>
            </Pressable>
          ))}
        </Glass>
        <Txt v="caption">Это не тест и не диагноз. Ответы — только для психолога. Они остаются на этом телефоне, пока вы сами их не отправите.</Txt>
      </Screen>
    );
  }
  return (
    <Screen gap={18}>
      <StepHeader step={n + 1} total={WEEKLY.length} onBack={back} />
      <Spacer h={12} />
      <Txt v="caption">За последние 7 дней</Txt>
      <Txt v="title">{WEEKLY[n].title}</Txt>
      <Choices key={n} items={WEEKLY_OPTIONS.map(([key, title]) => ({ key, title }))} onChange={(v) => setAnswers([...answers, v])} />
    </Screen>
  );
}
