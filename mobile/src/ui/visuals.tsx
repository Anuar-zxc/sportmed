/* Декоративные элементы из макета: фото с растворением в фон, мягкое свечение, «радар». */
import { useId } from 'react';
import { Image, View, type ImageSourcePropType, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Circle, Defs, LinearGradient, RadialGradient, Stop } from 'react-native-svg';
import { Fade, MetricFill } from './MetricFill';
import { usePalette } from './theme';
import { METRIC, type MetricKey } from './tokens';

/** Фото сверху экрана, внизу растворяется в фон темы (слой «fade» в Figma). */
export function PhotoHeader({ source, height = 540, fade = 140 }: { source: ImageSourcePropType; height?: number; fade?: number }) {
  const P = usePalette();
  return (
    <View style={{ position: 'absolute', top: 0, left: 0, right: 0, height }} pointerEvents="none">
      <Image source={source} style={{ width: '100%', height: '100%' }} resizeMode="cover" accessibilityIgnoresInvertColors />
      <Fade height={fade} color={P.bg} />
    </View>
  );
}

/** Мягкое свечение цвета показателя (в макете — эллипс с размытием 90). */
export function Glow({ metric, size, style, opacity = 0.45 }: { metric: MetricKey; size: number; style?: StyleProp<ViewStyle>; opacity?: number }) {
  const id = 'gl' + useId().replace(/[^a-zA-Z0-9]/g, '');
  const c = METRIC[metric];
  return (
    <View pointerEvents="none" style={[{ position: 'absolute', width: size, height: size }, style]}>
      <Svg width={size} height={size}>
        <Defs>
          <RadialGradient id={id} cx="50%" cy="50%" r="50%">
            <Stop offset="0" stopColor={c.to} stopOpacity={opacity} />
            <Stop offset="0.45" stopColor={c.from} stopOpacity={opacity * 0.7} />
            <Stop offset="1" stopColor={c.from} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Circle cx={size / 2} cy={size / 2} r={size / 2} fill={`url(#${id})`} />
      </Svg>
    </View>
  );
}

/** Концентрические круги экрана «Ищем браслет». */
export function Radar({ children, size = 260 }: { children?: React.ReactNode; size?: number }) {
  const rings = [{ d: 260, o: 0.06 }, { d: 196, o: 0.1 }, { d: 132, o: 0.16 }];
  const k = size / 260;
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center', alignSelf: 'center' }}>
      {rings.map((r) => (
        <View key={r.d} style={{ position: 'absolute', width: r.d * k, height: r.d * k, borderRadius: (r.d * k) / 2, backgroundColor: `rgba(31,53,200,${r.o})` }} />
      ))}
      <View style={{ width: 84 * k, height: 84 * k, borderRadius: 42 * k, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
        <MetricFill metric="readiness" radius={42 * k} />
        {children}
      </View>
    </View>
  );
}

/** Точки пейджера интро: активная — вытянутая. */
export function Dots({ index, count }: { index: number; count: number }) {
  const P = usePalette();
  return (
    <View style={{ flexDirection: 'row', gap: 6, alignItems: 'center' }} accessibilityLabel={`Экран ${index + 1} из ${count}`}>
      {Array.from({ length: count }, (_, i) => (
        <View key={i} style={{ width: i === index ? 22 : 6, height: 6, borderRadius: 3, backgroundColor: i === index ? P.ink : P.inkSoft }} />
      ))}
    </View>
  );
}

/** Градиентная «шапка» на всю ширину со скруглением снизу (экраны B2, C2). */
export function GradientHero({ metric, height }: { metric: MetricKey; height: number }) {
  return (
    <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, height, borderBottomLeftRadius: 40, borderBottomRightRadius: 40, overflow: 'hidden' }}>
      <MetricFill metric={metric} />
    </View>
  );
}

/** Кольцо замера ЭКГ: стеклянный круг, дорожка и дуга прогресса в цветах показателя. */
export function ProgressRing({ progress, metric = 'ecg', size = 260, stroke = 10, children }: { progress: number | null; metric?: MetricKey; size?: number; stroke?: number; children?: React.ReactNode }) {
  const P = usePalette();
  const id = 'pr' + useId().replace(/[^a-zA-Z0-9]/g, '');
  const c = METRIC[metric];
  const r = size / 2 - stroke / 2 - 1;
  const len = 2 * Math.PI * r;
  const p = Math.max(0, Math.min(1, progress ?? 0));
  return (
    <View style={{ width: size, height: size, alignSelf: 'center', alignItems: 'center', justifyContent: 'center' }}>
      <View style={{ position: 'absolute', width: size, height: size, borderRadius: size / 2, backgroundColor: P.glass, borderWidth: 1, borderColor: P.glassStroke, boxShadow: P.shadowCard }} />
      <Svg width={size} height={size} style={{ position: 'absolute' }}>
        <Defs>
          <LinearGradient id={id} x1="1" y1="0.5" x2="0" y2="0">
            <Stop offset="0" stopColor={c.from} />
            <Stop offset="1" stopColor={c.to} />
          </LinearGradient>
        </Defs>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={P.track} strokeOpacity={0.7} strokeWidth={stroke} fill="none" />
        {progress != null && p > 0 ? (
          <Circle cx={size / 2} cy={size / 2} r={r} stroke={`url(#${id})`} strokeWidth={stroke} fill="none" strokeLinecap="round"
            strokeDasharray={`${len * p} ${len}`} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
        ) : null}
      </Svg>
      {children}
    </View>
  );
}
