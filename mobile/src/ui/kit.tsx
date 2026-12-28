/* Базовые элементы интерфейса по «Компонентам v4» из Figma. Все цвета — из темы (usePalette). */
import { type ReactNode } from 'react';
import { KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, Text, View, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SvgXml } from 'react-native-svg';
import { ICONS, type IconName } from './icons';
import { MetricFill } from './MetricFill';
import { usePalette } from './theme';
import { ON_GRADIENT, R, SCREEN_PAD, T, TONE, type MetricKey, type Palette, type TextVariant } from './tokens';

export function Icon({ name, size = 24, color }: { name: IconName; size?: number; color?: string }) {
  const P = usePalette();
  /* Обёртка нужна вебу: иначе svg рисуется под соседним абсолютным слоем градиента. */
  return <View style={{ width: size, height: size }}><SvgXml xml={ICONS[name]} width={size} height={size} color={color ?? P.ink} /></View>;
}

/** Текст с начертанием из макета. white — для текста на градиенте. */
export function Txt({ v = 'body', style, children, lines, white, tone }: { v?: TextVariant; style?: StyleProp<TextStyle>; children: ReactNode; lines?: number; white?: boolean; tone?: 'ink' | 'muted' }) {
  const P = usePalette();
  const t = white ? 'white' : tone ?? TONE[v];
  const color = t === 'white' ? ON_GRADIENT.text : t === 'muted' ? P.muted : P.ink;
  return <Text style={[T[v], { color }, style]} numberOfLines={lines}>{children}</Text>;
}

export const glass = (P: Palette): ViewStyle => ({ backgroundColor: P.glass, borderWidth: 1, borderColor: P.glassStroke, boxShadow: P.shadowCard });

/** «Стеклянная» карточка: в светлой теме белая 72 %, в тёмной — белая 6 %. */
export function Glass({ style, children, radius = R.big }: { style?: StyleProp<ViewStyle>; children?: ReactNode; radius?: number }) {
  const P = usePalette();
  return <View style={[glass(P), { borderRadius: radius }, style]}>{children}</View>;
}

/** Карточка с градиентом показателя — одинаковая в обеих темах. */
export function GradientCard({ metric, style, children, radius = R.big }: { metric: MetricKey; style?: StyleProp<ViewStyle>; children?: ReactNode; radius?: number }) {
  const P = usePalette();
  return (
    <View style={[{ borderRadius: radius, boxShadow: P.shadowLift }, style]}>
      <MetricFill metric={metric} radius={radius} />
      {children}
    </View>
  );
}

export function Button({ title, onPress, kind = 'primary', disabled, style, icon }: { title: string; onPress?: () => void; kind?: 'primary' | 'secondary'; disabled?: boolean; style?: StyleProp<ViewStyle>; icon?: IconName }) {
  const P = usePalette();
  const primary = kind === 'primary';
  const color = primary ? P.onInv : P.ink;
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled} onPress={onPress}
      style={({ pressed }) => [s.btn, primary ? { backgroundColor: P.inv } : glass(P), { opacity: disabled ? 0.4 : pressed ? 0.85 : 1 }, style]}>
      {icon ? <Icon name={icon} size={18} color={color} /> : null}
      <Txt v="label" style={{ color }}>{title}</Txt>
    </Pressable>
  );
}

export function Chip({ title, kind = 'neutral', style }: { title: string; kind?: 'onGradient' | 'attention' | 'neutral'; style?: StyleProp<ViewStyle> }) {
  const P = usePalette();
  const bg = kind === 'onGradient' ? ON_GRADIENT.fill : kind === 'attention' ? P.attention : P.chip;
  const color = kind === 'onGradient' ? ON_GRADIENT.text : kind === 'attention' ? P.onAttention : P.ink;
  return (
    <View style={[s.chip, { backgroundColor: bg }, style]}>
      <Txt v="caption" style={{ color }}>{title}</Txt>
    </View>
  );
}

/** Круглая кнопка «назад» 44×44. На градиенте и на фото — полупрозрачная белая. */
export function BackButton({ onGradient, onPress }: { onGradient?: boolean; onPress?: () => void }) {
  const P = usePalette();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel="Назад" hitSlop={8}
      onPress={onPress || (() => (router.canGoBack() ? router.back() : router.replace('/')))}
      style={[s.round44, onGradient ? { backgroundColor: ON_GRADIENT.fill } : glass(P)]}>
      <Icon name="back" size={20} color={onGradient ? ON_GRADIENT.text : P.ink} />
    </Pressable>
  );
}

/** Шапка шага: назад, полоски прогресса, «2/5». */
export function StepHeader({ step, total, onBack }: { step: number; total: number; onBack?: () => void }) {
  const P = usePalette();
  return (
    <View style={s.stepHeader}>
      <BackButton onPress={onBack} />
      <View style={s.bars} accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: total, now: step }}>
        {Array.from({ length: total }, (_, i) => (
          <View key={i} style={[s.bar, { backgroundColor: i < step ? P.inv : P.track }]} />
        ))}
      </View>
      <Txt v="caption">{step}/{total}</Txt>
    </View>
  );
}

/** Шапка экрана: назад и заголовок рядом. */
export function TopBar({ title, onGradient, right }: { title: string; onGradient?: boolean; right?: ReactNode }) {
  return (
    <View style={s.topBar}>
      <BackButton onGradient={onGradient} />
      <Txt v="body" white={onGradient} style={{ flex: 1 }} lines={1}>{title}</Txt>
      {right}
    </View>
  );
}

export function Toggle({ value, onChange, label }: { value: boolean; onChange?: (v: boolean) => void; label: string }) {
  const P = usePalette();
  return (
    <Pressable accessibilityRole="switch" accessibilityLabel={label} accessibilityState={{ checked: value }} hitSlop={8}
      onPress={() => onChange?.(!value)} style={[s.toggle, { backgroundColor: value ? P.inv : P.track }]}>
      <View style={[s.knob, { alignSelf: value ? 'flex-end' : 'flex-start', backgroundColor: value ? P.knobOn : P.knobOff }]} />
    </Pressable>
  );
}

/** Переключатель «7 дней / 30 дней». */
export function Segmented<K extends string>({ items, value, onChange }: { items: { key: K; title: string }[]; value: K; onChange: (k: K) => void }) {
  const P = usePalette();
  return (
    <View style={[glass(P), s.segment]} accessibilityRole="tablist">
      {items.map((it) => {
        const on = it.key === value;
        return (
          <Pressable key={it.key} accessibilityRole="tab" accessibilityState={{ selected: on }} onPress={() => onChange(it.key)}
            style={[s.segItem, on && { backgroundColor: P.inv }]}>
            <Txt v="caption" style={{ color: on ? P.onInv : P.muted }}>{it.title}</Txt>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Шкала 1–5 для чек-ина. */
export function Scale({ value, onChange, left, right }: { value?: number; onChange: (v: number) => void; left: string; right: string }) {
  const P = usePalette();
  return (
    <View style={{ gap: 12 }}>
      <View style={s.scaleRow} accessibilityRole="radiogroup">
        {[1, 2, 3, 4, 5].map((n) => {
          const on = n === value;
          return (
            <Pressable key={n} accessibilityRole="radio" accessibilityState={{ checked: on }} accessibilityLabel={String(n)} onPress={() => onChange(n)}
              style={[s.scaleDot, on ? { backgroundColor: P.inv } : glass(P)]}>
              <Txt v="num22" style={{ color: on ? P.onInv : P.ink }}>{n}</Txt>
            </Pressable>
          );
        })}
      </View>
      <View style={s.scaleLabels}>
        <Txt v="caption">{left}</Txt>
        <Txt v="caption">{right}</Txt>
      </View>
    </View>
  );
}

/** Строка списка внутри стеклянной карточки. */
export function Row({ left, title, sub, right, onPress, last, titleColor }: { left?: ReactNode; title: string; sub?: string; right?: ReactNode; onPress?: () => void; last?: boolean; titleColor?: string }) {
  const P = usePalette();
  const body = (
    <View style={[s.row, !last && { borderBottomWidth: 1, borderBottomColor: P.divider }]}>
      {left}
      <View style={{ flex: 1, gap: 2 }}>
        <Txt v="body" style={titleColor ? { color: titleColor } : undefined}>{title}</Txt>
        {sub ? <Txt v="caption">{sub}</Txt> : null}
      </View>
      {right}
    </View>
  );
  return onPress ? <Pressable accessibilityRole="button" onPress={onPress}>{body}</Pressable> : body;
}

/** Иконка-плитка: с градиентом показателя, «инверсная» (тёмная в светлой теме) или нейтральная. */
export function IconTile({ icon, metric, size = 40, dark, radius = R.tile }: { icon: IconName; metric?: MetricKey; size?: number; dark?: boolean; radius?: number }) {
  const P = usePalette();
  const color = metric ? ON_GRADIENT.text : dark ? P.onInv : P.ink;
  return (
    <View style={[s.tile, { width: size, height: size, borderRadius: radius, backgroundColor: dark ? P.inv : metric ? undefined : P.chip }]}>
      {metric ? <MetricFill metric={metric} radius={radius} /> : null}
      <Icon name={icon} size={Math.round(size * 0.45)} color={color} />
    </View>
  );
}

/** Экран: фон темы, отступы макета (сверху 64, по бокам 24), прокрутка, закреплённый низ. */
export function Screen({ children, scroll = true, padTop = 64, padBottom = 40, style, footer, gap = 24 }: { children: ReactNode; scroll?: boolean; padTop?: number; padBottom?: number; style?: StyleProp<ViewStyle>; footer?: ReactNode; gap?: number }) {
  const P = usePalette();
  const insets = useSafeAreaInsets();
  const top = Math.max(insets.top + 8, padTop);
  const content = [{ paddingTop: top, paddingBottom: footer ? 32 : padBottom + insets.bottom, paddingHorizontal: SCREEN_PAD, gap }, style];
  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: P.bg }}>
      {scroll ? (
        <ScrollView style={{ flex: 1 }} contentContainerStyle={[{ flexGrow: 1 }, content]} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">{children}</ScrollView>
      ) : (
        <View style={[{ flex: 1 }, content]}>{children}</View>
      )}
      {footer ? <View style={{ paddingHorizontal: SCREEN_PAD, paddingTop: 24, paddingBottom: Math.max(insets.bottom, 40), gap: 24 }}>{footer}</View> : null}
    </KeyboardAvoidingView>
  );
}

/** За 30 дней данных ещё нет — говорим прямо, а не показываем неделю под другой подписью. */
export function NoMonth() {
  return (
    <Glass radius={24} style={{ padding: 20, gap: 6 }}>
      <Txt v="body">За 30 дней данных пока нет</Txt>
      <Txt v="caption">Браслет хранит только 3 дня. Приложение копит историю с каждой синхронизацией.</Txt>
    </Glass>
  );
}

/** Подпись к данным-примерам: их нельзя спутать со своими. */
export function SampleNote({ text = 'Это пример, не ваши данные' }: { text?: string }) {
  const P = usePalette();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 10, paddingHorizontal: 14, borderRadius: 18, backgroundColor: P.chip }}>
      <Icon name="info" size={16} />
      <Txt v="caption" tone="ink" style={{ flex: 1 }}>{text}</Txt>
    </View>
  );
}

export function Title({ title, sub }: { title: string; sub?: string }) {
  return (
    <View style={{ gap: 10 }}>
      <Txt v="title">{title}</Txt>
      {sub ? <Txt v="text">{sub}</Txt> : null}
    </View>
  );
}

export const Spacer = ({ h }: { h?: number }) => <View style={h ? { height: h } : { flex: 1 }} />;

export const s = StyleSheet.create({
  btn: { height: 58, borderRadius: 29, alignItems: 'center', justifyContent: 'center', alignSelf: 'stretch', flexDirection: 'row', gap: 8 },
  chip: { paddingVertical: 6, paddingHorizontal: 12, borderRadius: R.pill, alignSelf: 'flex-start' },
  round44: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  stepHeader: { flexDirection: 'row', alignItems: 'center', gap: 16, height: 44 },
  bars: { flex: 1, flexDirection: 'row', gap: 4 },
  bar: { flex: 1, height: 4, borderRadius: 2 },
  topBar: { flexDirection: 'row', alignItems: 'center', gap: 16, height: 44 },
  toggle: { width: 52, height: 32, borderRadius: 16, paddingHorizontal: 3, justifyContent: 'center' },
  knob: { width: 26, height: 26, borderRadius: 13, boxShadow: '0px 1px 3px 0px rgba(0,0,0,0.15)' },
  segment: { flexDirection: 'row', padding: 4, gap: 4, borderRadius: R.pill, height: 50 },
  segItem: { flex: 1, borderRadius: R.pill, alignItems: 'center', justifyContent: 'center' },
  scaleRow: { flexDirection: 'row', gap: 10 },
  scaleDot: { flex: 1, height: 58, borderRadius: 29, alignItems: 'center', justifyContent: 'center' },
  scaleLabels: { flexDirection: 'row', justifyContent: 'space-between' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 64, paddingVertical: 10 },
  tile: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
});
