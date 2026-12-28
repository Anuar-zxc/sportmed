/* C4 «Профиль». Здесь же — выбор темы: как в системе, светлая или тёмная. */
import { useState, type ReactNode } from 'react';
import { Alert, Pressable, View } from 'react-native';
import { router } from 'expo-router';
import { Glass, Icon, Screen, Toggle, Txt } from '@/ui/kit';
import { MetricFill } from '@/ui/MetricFill';
import { THEME_TITLES, useTheme, type ThemePref } from '@/ui/theme';
import type { IconName } from '@/ui/icons';
import { ROLE_TITLES, initials, isStaff, teamTitle, useSession, type Role } from '@/data/session';
import { consentsOf, disconnect, erase, pickRole, pickTeam, rolesOf, sync, useLink } from '@/data/link';
import { hhmm } from '@/data/dates';
import { MORNING_TIMES, setMorning } from '@/data/reminders';
import { settingsStore, updateSettings } from '@/data/settings';
import { setLock } from '@/data/lock';
import { exportMyData } from '@/data/myData';
import { accountStore, deleteAccount, recover, signOut } from '@/data/auth';
import { errorText, showLogin, type Login } from '@/data/authText';

function Item({ icon, title, value, onPress, last, children }: { icon: IconName; title: string; value?: string; onPress?: () => void; last?: boolean; children?: ReactNode }) {
  const { palette: P } = useTheme();
  return (
    <View style={!last ? { borderBottomWidth: 1, borderBottomColor: P.divider } : undefined}>
      <Pressable accessibilityRole={onPress ? 'button' : 'text'} disabled={!onPress} onPress={onPress} style={{ flexDirection: 'row', alignItems: 'center', gap: 14, padding: 12, minHeight: 60 }}>
        <View style={{ width: 36, height: 36, borderRadius: 12, backgroundColor: P.chip, alignItems: 'center', justifyContent: 'center' }}><Icon name={icon} size={18} /></View>
        <Txt v="body" style={{ flex: 1 }}>{title}</Txt>
        {value ? <Txt v="caption">{value}</Txt> : null}
        {onPress ? <Icon name="chev" size={16} /> : null}
      </Pressable>
      {children}
    </View>
  );
}

/** Ряд вариантов под строкой меню. */
function Choice<K extends string | null>({ items, value, onChange }: { items: [K, string][]; value: K; onChange: (k: K) => void }) {
  const { palette: P } = useTheme();
  return (
    <View style={{ flexDirection: 'row', gap: 6, paddingHorizontal: 12, paddingBottom: 12 }} accessibilityRole="radiogroup">
      {items.map(([k, title]) => {
        const on = k === value;
        return (
          <Pressable key={title} accessibilityRole="radio" accessibilityState={{ checked: on }} onPress={() => onChange(k)}
            style={{ flex: 1, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? P.inv : P.chip }}>
            <Txt v="caption" style={{ color: on ? P.onInv : P.ink }}>{title}</Txt>
          </Pressable>
        );
      })}
    </View>
  );
}

export default function ProfileScreen() {
  const { palette: P, pref, setPref } = useTheme();
  const s = useSession();
  const [themeOpen, setThemeOpen] = useState(false);
  const [timeOpen, setTimeOpen] = useState(false);
  const { morning, demo, lock } = settingsStore.use();
  const pickLock = (v: boolean) => { setLock(v).then((ok) => { if (!ok && v) Alert.alert('Защита не включена', 'Проверьте, что на телефоне включён Face ID или код-пароль'); }).catch(failed); };
  const pickTime = (t: string | null) => { setMorning(t).then((ok) => { if (!ok) Alert.alert('Уведомления выключены', 'Разрешите их для SportMed в настройках телефона'); }).catch(failed); };
  const l = useLink(), c = consentsOf(l.me), staff = isStaff(s.role), roles = rolesOf(l.me, l.teamId);
  const teams = l.me?.role === 'staff' ? l.me.teams : [];
  const failed = () => Alert.alert('Не получилось', 'Попробуйте ещё раз');
  const askLogout = () => Alert.alert('Выйти?', staff ? 'Чтобы войти снова, понадобится новый код из кабинета. Заметки останутся на телефоне.' : 'Чтобы войти снова, понадобится новый код от врача или тренера. Записи останутся на телефоне.', [
    { text: 'Отмена', style: 'cancel' },
    { text: 'Выйти', onPress: () => { signOut().catch(() => undefined); disconnect().then(() => router.replace('/onboarding')).catch(failed); } },
  ]);
  const me = accountStore.use();
  const login: Login | null = me.email ? { email: me.email } : me.phone ? { phone: me.phone } : null;
  /* Пароль меняем через код: так его не сменит тот, кто взял открытый телефон. */
  const askPassword = () => { if (login) Alert.alert('Сменить пароль?', `Пришлём код: ${showLogin(login)}`, [{ text: 'Отмена', style: 'cancel' }, { text: 'Получить код', onPress: () => { recover(login).then((e) => { if (e) Alert.alert('Не получилось', e); }).catch(failed); } }]); };
  const remove = async () => {
    const r = await deleteAccount();
    if (!r.ok) { Alert.alert('Аккаунт не удалён', errorText(r.error)); return; }
    const e = await erase();
    if (e) { Alert.alert('Не удалено', e); return; }
    router.replace('/onboarding');
  };
  const askDelete = () => Alert.alert(staff ? 'Стереть данные с телефона?' : 'Удалить аккаунт и данные?', staff ? 'Сотрём вход и ваши заметки. Учётную запись в кабинете удаляет администратор.' : 'Отзовём согласие, отключим телефон и сотрём с него всё. То, что уже на сервере, удалит администратор команды: он получит уведомление.', [
    { text: 'Отмена', style: 'cancel' },
    { text: 'Удалить', style: 'destructive', onPress: () => { remove().catch(failed); } },
  ]);
  const role = ROLE_TITLES[s.role];
  return (
    <Screen padBottom={120} gap={20}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16 }}>
        <View style={{ width: 72, height: 72, borderRadius: 36, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', boxShadow: P.shadowLift }}>
          <MetricFill metric="hrv" radius={36} />
          <Txt v="h2" white>{initials(s.name) || '?'}</Txt>
        </View>
        <View style={{ flex: 1, gap: 4 }}>
          <Txt v="h2">{s.name || 'Без имени'}</Txt>
          <Txt v="caption">{role[0].toUpperCase() + role.slice(1)} · {teamTitle(s)}</Txt>
        </View>
      </View>
      <View style={{ height: 4 }} />
      {roles.length > 1 || teams.length > 1 ? (
        <Glass style={{ padding: 8 }}>
          {teams.length > 1 ? <Item icon="team" title="Команда" last={roles.length < 2}><Choice items={teams.map((t) => [t.id, t.name] as [string, string])} value={l.teamId} onChange={pickTeam} /></Item> : null}
          {roles.length > 1 ? <Item icon="stetho" title="Показывать как" last><Choice<Role> items={roles.map((r) => [r, r === 'doctor' ? 'Врачу' : 'Тренеру'] as [Role, string])} value={s.role} onChange={pickRole} /></Item> : null}
        </Glass>
      ) : null}
      {login ? (
        <Glass style={{ padding: 8 }}>
          <Item icon="team" title={'email' in login ? 'Почта' : 'Телефон'} value={showLogin(login)} />
          <Item icon="lock" title="Сменить пароль" last onPress={askPassword} />
        </Glass>
      ) : null}
      <Glass style={{ padding: 8 }}>
        {isStaff(s.role) ? null : (
          <Item icon="bell" title="Напоминать о чек-ине" value={morning ?? 'выкл'} onPress={() => setTimeOpen(!timeOpen)}>
            {timeOpen ? <Choice items={[[null, 'Выкл'], ...MORNING_TIMES.map((t) => [t, t] as [string, string])]} value={morning} onChange={pickTime} /> : null}
          </Item>
        )}
        {isStaff(s.role) ? null : <Item icon="team" title="Кто видит мои данные" onPress={() => router.push('/onboarding/access')} />}
        {isStaff(s.role) ? null : <Item icon="shield" title="Согласия" value={c.personal && c.health ? 'даны' : 'не даны'} onPress={() => router.push('/onboarding/consent')} />}
        <Item icon="sync" title="Сервер команды" value={l.offline ? 'нет связи' : l.problem ? 'ошибка' : l.at ? `в ${hhmm(l.at)}` : '…'} onPress={() => { sync(); }} />
        <Item icon="download" title="Скачать записи с телефона" last onPress={() => { exportMyData().catch(failed); }} />
      </Glass>
      <Glass style={{ padding: 20, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View style={{ flex: 1, gap: 2 }}><Txt v="body">Вход по Face ID</Txt><Txt v="caption">Приложение закроется, если выйти из него на минуту</Txt></View>
        <Toggle value={lock} onChange={pickLock} label="Вход по Face ID" />
      </Glass>
      <Glass style={{ padding: 8 }}>
        <Item icon="globe" title="Язык" value="Русский" />
        <Item icon="sun" title="Тема" value={THEME_TITLES[pref]} onPress={() => setThemeOpen(!themeOpen)} last>
          {themeOpen ? (
            <Choice items={(['system', 'light', 'dark'] as ThemePref[]).map((k) => [k, THEME_TITLES[k]])} value={pref} onChange={setPref} />
          ) : null}
        </Item>
      </Glass>
      {isStaff(s.role) ? null : (
        <Glass style={{ padding: 20, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <View style={{ flex: 1, gap: 2 }}><Txt v="body">Показать примеры</Txt><Txt v="caption">Как всё выглядит с браслетом. Ваши данные не изменятся</Txt></View>
          <Toggle value={demo} onChange={(v) => updateSettings({ demo: v })} label="Показать примеры" />
        </Glass>
      )}
      <Glass style={{ padding: 8 }}>
        <Item icon="logout" title="Выйти из аккаунта" last onPress={askLogout} />
      </Glass>
      <Pressable accessibilityRole="button" hitSlop={10} onPress={askDelete} style={{ marginLeft: 4, alignSelf: 'flex-start' }}><Txt v="caption">{staff ? 'Стереть данные с телефона' : 'Удалить аккаунт и данные'}</Txt></Pressable>
    </Screen>
  );
}
