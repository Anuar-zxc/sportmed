/* «Что-то заболело» — сообщить в любой момент, не дожидаясь утра. */
import { router } from 'expo-router';
import { Button, Screen, Title, TopBar } from '@/ui/kit';
import { HealthForm, useHealthForm } from '@/screens/HealthForm';
import { getMorning, isRed, updateMorning } from '@/data/checkin';
import { submitCheckin } from '@/data/link';

export default function Report() {
  const now = getMorning().health;
  const form = useHealthForm(now);
  const save = (health = form.value()) => { updateMorning({ health }); submitCheckin(); if (health && (!getMorning().checkinAt || isRed(health))) router.replace('/send?to=doctor'); // без чек-ина сервер жалобу не примет
     else if (router.canGoBack()) router.back(); else router.replace('/'); };
  return (
    <Screen gap={18} footer={form.kind ? <Button title={form.action} disabled={!form.ready} onPress={() => save()} /> : undefined}>
      <TopBar title="Боль или болезнь" />
      <Title title="Что случилось?" />
      <HealthForm form={form} onFine={now ? () => save(null) : undefined} />
    </Screen>
  );
}
