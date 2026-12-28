/* Сюда возвращается страница Google или Apple. На iPhone адрес перехватывает система, на Android экран мелькает. */
import { router } from 'expo-router';
import { Button, Screen, Spacer, Txt } from '@/ui/kit';

export default function Callback() {
  return (
    <Screen scroll={false} footer={<Button kind="secondary" title="Вернуться ко входу" onPress={() => router.replace('/auth')} />}>
      <Spacer /><Txt v="h2" style={{ textAlign: 'center' }}>Входим…</Txt><Spacer />
    </Screen>
  );
}
