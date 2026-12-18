/* B5: как снять ЭКГ. */
import { View } from 'react-native';
import { router } from 'expo-router';
import { Button, Screen, Spacer, Title, TopBar } from '@/ui/kit';
import { PhotoHeader } from '@/ui/visuals';

export default function EcgHow() {
  return (
    <View style={{ flex: 1 }}>
      <Screen scroll={false} footer={<Button title="Начать замер" onPress={() => router.push('/ecg/measure')} />}>
        <PhotoHeader source={require('../../../assets/photos/ecg-finger.jpg')} height={500} />
        <TopBar title="ЭКГ и HRV" />
        <Spacer />
        <Title title={'Палец — на металл\nбраслета'} sub="Сидите спокойно, руки на столе · 40 секунд" />
      </Screen>
    </View>
  );
}
