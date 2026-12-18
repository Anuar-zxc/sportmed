import { TabsWithBar } from '@/ui/TabBar';

export default function StaffTabs() {
  return (
    <TabsWithBar tabs={[
      { name: 'team', href: '/team', title: 'Команда', icon: 'team' },
      { name: 'alerts', href: '/alerts', title: 'Уведомления', icon: 'bell' },
      { name: 'device', href: '/device', title: 'Браслет', icon: 'band' },
      { name: 'me', href: '/me', title: 'Профиль', icon: 'user' },
    ]} />
  );
}
