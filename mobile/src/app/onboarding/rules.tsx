/* Последний шаг для штаба: что вы видите и чего не видите. */
import { View } from 'react-native';
import { Redirect, router } from 'expo-router';
import { Button, Glass, Icon, Screen, Spacer, StepHeader, Title, Txt } from '@/ui/kit';
import { updateSession, useSession, type Role } from '@/data/session';

const RULES: Record<Exclude<Role, 'athlete'>, { yes: string[]; no: string[] }> = {
  coach: { yes: ['Готовность, сон, усталость и боль', 'Нагрузку и риск травмы', 'Браслет и решения врача'], no: ['Ответы о стрессе и настроении', 'Комментарий спортсмена', 'Оценки риска заболеваний по ЭКГ'] },
  doctor: { yes: ['Ответы чек-ина и комментарий', 'Браслет и ЭКГ с отметками ритма', 'Нагрузку и риск травмы'], no: ['Ответы о стрессе и настроении: их видит психолог'] },
};

export default function Rules() {
  const s = useSession();
  if (s.role === 'athlete') return <Redirect href="/onboarding" />;
  const r = RULES[s.role];
  const list = (items: string[], ok: boolean) => items.map((t) => (
    <View key={t} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
      <Icon name={ok ? 'check' : 'lock'} size={18} /><Txt v="body" style={{ flex: 1 }}>{t}</Txt>
    </View>
  ));
  return (
    <Screen footer={<><Txt v="caption" style={{ textAlign: 'center' }}>Не пересылайте данные спортсменов за пределы штаба</Txt>
      <Button title="Принимаю и вхожу" onPress={() => { updateSession({ onboarded: true }); router.replace('/'); }} /></>}>
      <StepHeader step={3} total={3} />
      <Spacer h={12} />
      <Title title={'Что вы видите\nо спортсменах'} />
      <Glass style={{ padding: 20, gap: 16 }}><Txt v="caption">Видите</Txt>{list(r.yes, true)}</Glass>
      <Glass style={{ padding: 20, gap: 16 }}><Txt v="caption">Не видите</Txt>{list(r.no, false)}</Glass>
    </Screen>
  );
}
