import { TabsWithBar } from '@/ui/TabBar';

export default function AthleteTabs() {
  return (
    <TabsWithBar tabs={[
      { name: 'today', href: '/today', title: 'Сегодня', icon: 'home' },
      { name: 'metrics', href: '/metrics', title: 'Показатели', icon: 'grid' },
      { name: 'band', href: '/band', title: 'Браслет', icon: 'band' },
      { name: 'profile', href: '/profile', title: 'Профиль', icon: 'user' },
    ]} />
  );
}
