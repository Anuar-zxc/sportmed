/* B1 «Сегодня» — главный экран спортсмена. */
import { Alert, Pressable, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { Chip, Glass, GradientCard, Icon, IconTile, SampleNote, Screen, Txt } from '@/ui/kit';
import { ON_GRADIENT, R, type MetricKey } from '@/ui/tokens';
import { demo } from '@/data/demo';
import { useBand } from '@/band';
import { complaint, readinessOf, useMorning } from '@/data/checkin';
import { useMine } from '@/data/link';
import { STATUS } from '@/data/team';
import { SyncNote } from '@/ui/SyncNote';
import { greeting, hhmm, todayLabel } from '@/data/dates';
import { useMetrics } from '@/data/metrics';
import { firstName, useSession } from '@/data/session';
import { settingsStore, useDemo } from '@/data/settings';
import { enablePhoneSteps, spaced, useStepsToday } from '@/data/steps';
import { useWeekly } from '@/data/weekly';
import { verdictTitle } from '@/data/decisions';
import { MetricFill } from '@/ui/MetricFill';
import { usePalette } from '@/ui/theme';
import type { IconName } from '@/ui/icons';

function SmallMetric({ metric, value, label, href }: { metric: MetricKey; value: string | number; label: string; href: string }) {
  return (
    <Pressable style={{ flex: 1 }} accessibilityRole="button" accessibilityLabel={`${label}: ${value}`} onPress={() => router.push(href as never)}>
      <GradientCard metric={metric} radius={R.card} style={st.small}>
        <Txt v="num22" white>{value}</Txt>
        <Txt v="caption" white>{label}</Txt>
      </GradientCard>
    </Pressable>
  );
}

/** Шаги за день и цель. Нет браслета — предлагаем шагомер телефона. */
function StepsCard({ sample }: { sample: boolean }) {
  const P = usePalette();
  const { goal, phoneSteps } = settingsStore.use();
  const real = useStepsToday();
  const known = useMine()?.today.band, onServer = Math.max(known?.day?.steps ?? 0, known?.steps ?? 0); // что браслет уже передал раньше
  const source = sample || onServer > (real.value ?? 0) ? 'браслет' : real.source;
  const value = sample ? 4800 : phoneSteps ? Math.max(real.value ?? 0, onServer) : Math.max(real.value ?? 0, onServer) || null; // ноль без шагомера телефона — предлагаем включить
  const enable = () => enablePhoneSteps().then((ok) => { if (!ok) Alert.alert('Шагомер недоступен', 'Разрешите SportMed доступ к движению в настройках телефона или подключите браслет'); }).catch(() => undefined);
  const pct = value == null ? 0 : Math.min(1, value / goal);
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={value == null ? 'Шаги: включить шагомер телефона' : `Шаги: ${value} из ${goal}`} onPress={() => (value == null ? enable() : router.push('/metric/steps'))}>
      <Glass style={{ padding: 20, gap: 14 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
          <IconTile icon="steps" metric="steps" size={48} />
          <View style={{ flex: 1, gap: 2 }}>
            <Txt v="caption">{value == null ? 'Шаги' : source ? `Шаги · ${source}` : 'Шаги'}</Txt>
            {value == null ? <Txt v="body">Считать шаги телефоном</Txt> : <Txt v="num30" tone="ink" style={{ color: P.ink }}>{spaced(value)}</Txt>}
          </View>
          {value == null ? <Icon name="chev" size={18} /> : <Txt v="caption">{pct >= 1 ? 'цель есть' : `цель ${spaced(goal)}`}</Txt>}
        </View>
        {value == null ? null : <View style={{ height: 8, borderRadius: 4, backgroundColor: P.track, overflow: 'hidden' }}><View style={{ width: `${Math.max(2, pct * 100)}%`, height: 8, borderRadius: 4, overflow: 'hidden' }}><MetricFill metric="steps" radius={4} /></View></View>}
        {value != null && !phoneSteps && !sample ? <Pressable accessibilityRole="button" hitSlop={8} onPress={enable}><Txt v="small">Добавить шагомер телефона</Txt></Pressable> : null}
      </Glass>
    </Pressable>
  );
}

function ActionRow({ icon, title, sub, done, href, last }: { icon: IconName; title: string; sub: string; done?: boolean; href: string; last?: boolean }) {
  const P = usePalette();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${title}. ${sub}`} onPress={() => router.push(href as never)}
      style={[{ flexDirection: 'row', alignItems: 'center', gap: 14, padding: 10, minHeight: 64 }, !last && { borderBottomWidth: 1, borderBottomColor: P.divider }]}>
      <IconTile icon={icon} size={40} />
      <View style={{ flex: 1, gap: 2 }}><Txt v="body">{title}</Txt><Txt v="caption">{sub}</Txt></View>
      <Icon name={done ? 'check' : 'chev'} size={18} />
    </Pressable>
  );
}

/** Решение врача или тренера на сегодня. */
function StaffWord() {
  const d = useMine()?.decision;
  if (!d) return null;
  return (
    <Glass style={{ padding: 18, flexDirection: 'row', gap: 14 }}>
      <IconTile icon={d.byDoctor ? 'stetho' : 'whistle'} dark size={40} />
      <View style={{ flex: 1, gap: 2 }}><Txt v="caption">{`На сегодня · ${d.by}`}</Txt><Txt v="body">{verdictTitle(d.status, d.byDoctor)}</Txt>{d.comment ? <Txt v="caption" tone="ink">{d.comment}</Txt> : null}</View>
    </Glass>
  );
}

export default function Today() {
  const band = useBand();
  const sample = useDemo();
  const { name } = useSession();
  const battery = band.battery ?? (sample ? demo.battery : null);
  const m = useMorning();
  const metrics = useMetrics();
  const mine = useMine();
  const did = !!m.checkinAt || mine?.today.readiness != null; // чек-ин можно пройти и по ссылке на сайте
  const ready = readinessOf(m) ?? mine?.now.readiness ?? null; // свой ответ новее ответа сервера
  const week = useWeekly();
  const trained = m.trainings.at(-1);
  /* Готовность — ответ на первый вопрос чек-ина. Сигнал и статус считаются по всей истории, как на сайте. */
  const sick = complaint(m.health);
  const hero = sample ? { title: 'Готовность', value: demo.readiness, chip: demo.readinessNote, text: demo.plan }
    : { title: 'Готовность', value: ready, chip: sick ? sick.chip : ready == null ? 'нужен чек-ин' : mine?.now.readiness === ready ? STATUS[mine.now.status] : 'по чек-ину',
      text: sick ? sick.text : ready == null ? 'Минута на вопросы — и посчитаем' : (mine?.now.readiness === ready && mine.now.signal) || 'По вашему ответу. Решение о тренировке — за тренером и врачом' };
  return (
    <Screen padBottom={120} style={{ gap: 20 }}>
      <View style={st.head}>
        <View style={{ flex: 1, gap: 2 }}>
          <Txt v="caption">{todayLabel()}</Txt>
          <Txt v="h2" lines={1}>{greeting()}{name ? `, ${firstName(name)}` : ''}</Txt>
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel={battery == null ? 'Браслет не подключён' : `Браслет, заряд ${battery}%`} onPress={() => router.push('/band')}>
          <Glass radius={22} style={st.batt}>
            <Icon name="band" size={16} />
            <Txt v="caption" tone="ink">{battery == null ? '—' : `${battery}%`}</Txt>
          </Glass>
        </Pressable>
      </View>

      {sample ? <SampleNote /> : <><SyncNote /><StaffWord /></>}
      <Pressable accessibilityRole="button" accessibilityLabel={hero.value == null ? 'Готовность: пройдите чек-ин' : `${hero.title} ${hero.value} из 100, ${hero.chip}. ${hero.text}`} onPress={() => router.push(hero.value == null ? '/checkin/1' : '/readiness')}>
        <GradientCard metric="readiness" radius={R.hero} style={st.hero}>
          <View style={st.heroTop}>
            <Txt v="body" white style={{ flex: 1 }}>{hero.title}</Txt>
            <View style={st.round36}><Icon name="arrowUpRight" size={18} color={ON_GRADIENT.text} /></View>
          </View>
          <View style={st.big}>
            <Txt v="num88">{hero.value ?? '—'}</Txt>
            {hero.value == null ? null : <Txt v="body" white style={{ marginBottom: 8 }}>/100</Txt>}
          </View>
          <Chip kind="onGradient" title={hero.chip} />
          <Txt v="text" white>{hero.text}</Txt>
        </GradientCard>
      </Pressable>

      <View style={st.section}>
        <Txt v="body" style={{ flex: 1 }}>Утро</Txt>
        <Txt v="caption">{(did ? 1 : 0) + (m.ecgAt ? 1 : 0)} из 2</Txt>
      </View>

      <View style={st.pair}>
        <Pressable style={{ flex: 1 }} accessibilityRole="button" accessibilityLabel={did ? 'Чек-ин, готово' : 'Чек-ин, 1 минута'} onPress={() => router.push('/checkin/1')}>
          <Glass style={st.task}>
            <View style={st.taskTop}><IconTile icon="clip" dark /><Icon name={did ? 'check' : 'chev'} size={18} /></View>
            <View style={{ gap: 2 }}><Txt v="body">Чек-ин</Txt><Txt v="caption">{m.checkinAt ? `готово · ${hhmm(m.checkinAt)}` : did ? 'готово' : '1 минута'}</Txt></View>
          </Glass>
        </Pressable>
        <Pressable style={{ flex: 1 }} accessibilityRole="button" accessibilityLabel={m.ecgAt ? 'ЭКГ и HRV, готово' : 'ЭКГ и HRV, 40 секунд'} onPress={() => router.push('/ecg')}>
          <GradientCard metric="ecg" style={st.task}>
            <View style={st.taskTop}>
              <View style={[st.tile40]}><Icon name="pulse" size={18} color={ON_GRADIENT.text} /></View>
              <Icon name={m.ecgAt ? 'check' : 'chev'} size={18} color={ON_GRADIENT.text} />
            </View>
            <View style={{ gap: 2 }}><Txt v="body" white>ЭКГ и HRV</Txt><Txt v="caption" white>{m.ecgAt ? `готово · ${hhmm(m.ecgAt)}` : '40 секунд'}</Txt></View>
          </GradientCard>
        </Pressable>
      </View>

      <StepsCard sample={sample} />

      <Glass style={{ padding: 8 }}>
        <ActionRow icon="spark" title="После тренировки" sub={trained ? `${trained.type} · ${trained.minutes} мин × ${trained.rpe}` : 'Как прошло и насколько тяжело'} done={!!trained} href="/training" />
        <ActionRow icon="hand" title="Боль или болезнь" sub={m.health ? [...m.health.zones, ...m.health.symptoms].join(', ') : 'Сообщить врачу'} done={!!m.health} href="/report" />
        <ActionRow icon="brain" title="Моя неделя" sub={week ? 'Готово · для психолога' : 'Шесть вопросов для психолога'} done={!!week} href="/weekly" />
        <ActionRow icon="team" title="Написать в чат" sub="Сводка для тренера, врача или психолога" href="/send" />
        <ActionRow icon="clip" title="Дневник" sub="Прошлые дни и тренировки" href="/diary" last />
      </Glass>

      <View style={[st.pair, { gap: 10 }]}>
        <SmallMetric metric="sleep" value={metrics.sleep.value ?? '—'} label="Сон" href="/metric/sleep" />
        <SmallMetric metric="pulse" value={metrics.pulse.value ?? '—'} label="Пульс" href="/metric/pulse" />
        <SmallMetric metric="hrv" value={metrics.hrv.value ?? '—'} label="HRV" href="/metric/hrv" />
      </View>
    </Screen>
  );
}

const st = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  batt: { height: 40, flexDirection: 'row', alignItems: 'center', gap: 6, paddingLeft: 12, paddingRight: 14 },
  hero: { padding: 24, gap: 14 },
  heroTop: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 36 },
  round36: { width: 36, height: 36, borderRadius: 18, backgroundColor: ON_GRADIENT.fill, alignItems: 'center', justifyContent: 'center' },
  big: { flexDirection: 'row', alignItems: 'flex-end', gap: 6 },
  section: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  pair: { flexDirection: 'row', gap: 12 },
  task: { height: 140, padding: 18, justifyContent: 'space-between' },
  taskTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  tile40: { width: 40, height: 40, borderRadius: 14, backgroundColor: ON_GRADIENT.fill, alignItems: 'center', justifyContent: 'center' },
  small: { height: 74, padding: 14, gap: 2 },
});
