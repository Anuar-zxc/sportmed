import { TabsWithBar } from '@/ui/TabBar';

export default function StaffTabs() {
  return (
    <TabsWithBar tabs={[
      { name: 'team', href: '/team', title: 'Команда', icon: 'team' },
      { name: 'alerts', href: '/alerts', title: 'Сигналы', icon: 'bell' },
      { name: 'me', href: '/me', title: 'Профиль', icon: 'user' },
    ]} />
  );
}
