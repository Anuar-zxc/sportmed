/* Закрывает приложение, пока телефон не узнал владельца: при запуске и если его не было дольше минуты.
 * Свёрнутое приложение тоже прикрыто — в списке открытых не видно данных. */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { AppState, View } from 'react-native';
import { Button, Icon, Screen, Spacer, Txt } from './kit';
import { usePalette } from './theme';
import { setOpen, unlock, useOpen } from '@/data/lock';
import { settingsStore } from '@/data/settings';
import { useSession } from '@/data/session';

const AWAY = 60000;

export function LockGate({ children }: { children: ReactNode }) {
  const P = usePalette();
  const { lock } = settingsStore.use(), { onboarded } = useSession();
  const on = lock && onboarded;
  const open = useOpen();
  const [hidden, setHidden] = useState(false);
  const left = useRef(0), asking = useRef(false);

  const ask = useCallback(async () => {
    if (asking.current) return;
    asking.current = true;
    if (await unlock()) { left.current = 0; setOpen(true); }
    asking.current = false;
  }, []);

  useEffect(() => {
    if (!on) return;
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'background') left.current = Date.now();
      setHidden(s !== 'active' && !asking.current);
      if (s === 'active' && left.current && Date.now() - left.current > AWAY) setOpen(false);
    });
    return () => sub.remove();
  }, [on]);
  useEffect(() => { if (on && !open) { const t = setTimeout(ask, 300); return () => clearTimeout(t); } }, [on, open, ask]);

  const locked = on && !open;
  return (
    <View style={{ flex: 1 }}>
      {children}
      {on && (locked || hidden) ? (
        <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: P.bg }} accessibilityViewIsModal>
          <Screen scroll={false} footer={locked ? <Button title="Войти" onPress={ask} /> : undefined}>
            <Spacer />
            <View style={{ alignItems: 'center', gap: 14 }}><Icon name="lock" size={40} /><Txt v="h2">SportMed закрыт</Txt><Txt v="text">Данные видит только владелец телефона</Txt></View>
            <Spacer />
          </Screen>
        </View>
      ) : null}
    </View>
  );
}
