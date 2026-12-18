/* Плавающая нижняя панель из «V3/TabBar»: активная вкладка — «таблетка» с подписью,
 * остальные — иконки. Своя разметка поверх безголовых вкладок Expo Router (expo-router/ui). */
import { Pressable, StyleSheet, View } from 'react-native';
import { TabList, TabSlot, TabTrigger, Tabs, type TabTriggerSlotProps } from 'expo-router/ui';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon, Txt } from './kit';
import type { IconName } from './icons';
import { usePalette } from './theme';

export type TabDef = { name: string; href: string; title: string; icon: IconName };

function TabButton({ isFocused, title, icon, ref, ...props }: TabTriggerSlotProps & { title: string; icon: IconName }) {
  const P = usePalette();
  return (
    <Pressable ref={ref as never} {...props} accessibilityRole="tab" accessibilityLabel={title} accessibilityState={{ selected: !!isFocused }}
      style={[st.item, isFocused && [st.active, { backgroundColor: P.inv }]]}>
      <Icon name={icon} size={isFocused ? 22 : 24} color={isFocused ? P.onInv : P.muted} />
      {isFocused ? <Txt v="caption" style={{ color: P.onInv }}>{title}</Txt> : null}
    </Pressable>
  );
}

export function TabsWithBar({ tabs }: { tabs: TabDef[] }) {
  const P = usePalette();
  const insets = useSafeAreaInsets();
  /* TabList с asChild раскладывает стиль в объект — передаём уже «сплющенный» стиль. */
  const barStyle = StyleSheet.flatten([st.bar, { backgroundColor: P.tabBar, borderColor: P.glassStroke, boxShadow: P.shadowCard, bottom: Math.max(insets.bottom, 28) }]);
  return (
    <Tabs style={{ flex: 1, backgroundColor: P.bg }}>
      <TabSlot />
      <TabList asChild>
        <View style={barStyle}>
          {tabs.map((t) => (
            <TabTrigger key={t.name} name={t.name} href={t.href as never} asChild>
              <TabButton title={t.title} icon={t.icon} />
            </TabTrigger>
          ))}
        </View>
      </TabList>
    </Tabs>
  );
}

const st = StyleSheet.create({
  bar: { position: 'absolute', left: 24, right: 24, height: 68, borderRadius: 34, borderWidth: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 8 },
  item: { height: 52, minWidth: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8 },
  active: { paddingLeft: 16, paddingRight: 20 },
});
