/* Градиентная заливка карточек показателей — точная копия слоёв из Figma:
 * линейный градиент от тёмного края к светлому, сверху блик и тень двумя радиальными.
 * Матрицы — gradientTransform из макета; SVG ждёт обратную матрицу в долях карточки. */
import { useId, useRef, useState } from 'react';
import { StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import Svg, { Defs, LinearGradient, RadialGradient, Rect, Stop } from 'react-native-svg';
import { METRIC, type MetricKey } from './tokens';

type M = [[number, number, number], [number, number, number]];
const LIN: M = [[0.7, 0.7, -0.2], [-0.7, 0.7, 0.5]];
const GLOW: M = [[0.9091, 0, 0.4545], [0, 1, -0.35]];
const SHADE: M = [[0.8333, 0, -0.3333], [0, 1, 0.5]];

/** Figma хранит перенос «карточка → градиент»; SVG — «градиент → карточка». */
export function svgMatrix(m: M): string {
  const [[a, b, c], [d, e, f]] = m;
  const det = a * e - b * d;
  const p = e / det, q = -b / det, r = (b * f - c * e) / det;
  const s = -d / det, t = a / det, w = (c * d - a * f) / det;
  const n = (x: number) => +x.toFixed(5);
  return `matrix(${n(p)} ${n(s)} ${n(q)} ${n(t)} ${n(r)} ${n(w)})`;
}
const T_LIN = svgMatrix(LIN), T_GLOW = svgMatrix(GLOW), T_SHADE = svgMatrix(SHADE);

export function MetricFill({ metric, radius = 0 }: { metric: MetricKey; radius?: number }) {
  const raw = useId();
  const id = 'g' + raw.replace(/[^a-zA-Z0-9]/g, '');
  const c = METRIC[metric];
  /* react-native-svg не перерисовывает «100 %», когда карточка меняет размер, — пересоздаём рисунок. */
  const size = useRef('');
  const [version, setVersion] = useState(0);
  const onLayout = (e: LayoutChangeEvent) => {
    const next = `${Math.round(e.nativeEvent.layout.width)}x${Math.round(e.nativeEvent.layout.height)}`;
    if (size.current && size.current !== next) setVersion((v) => v + 1);
    size.current = next;
  };
  return (
    <View pointerEvents="none" onLayout={onLayout} style={[StyleSheet.absoluteFill, { borderRadius: radius, overflow: 'hidden' }]}>
      <Svg key={version} width="100%" height="100%">
        <Defs>
          <LinearGradient id={id + 'l'} x1="0" y1="0.5" x2="1" y2="0.5" gradientUnits="objectBoundingBox" gradientTransform={T_LIN}>
            <Stop offset="0" stopColor={c.from} />
            <Stop offset="1" stopColor={c.to} />
          </LinearGradient>
          <RadialGradient id={id + 'g'} cx="0.5" cy="0.5" r="0.5" gradientUnits="objectBoundingBox" gradientTransform={T_GLOW}>
            <Stop offset="0" stopColor={c.glow} stopOpacity={0.55} />
            <Stop offset="1" stopColor={c.glow} stopOpacity={0} />
          </RadialGradient>
          <RadialGradient id={id + 's'} cx="0.5" cy="0.5" r="0.5" gradientUnits="objectBoundingBox" gradientTransform={T_SHADE}>
            <Stop offset="0" stopColor={c.from} stopOpacity={0.45} />
            <Stop offset="1" stopColor={c.from} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Rect x="0" y="0" width="100%" height="100%" fill={`url(#${id}l)`} />
        <Rect x="0" y="0" width="100%" height="100%" fill={`url(#${id}g)`} />
        <Rect x="0" y="0" width="100%" height="100%" fill={`url(#${id}s)`} />
      </Svg>
    </View>
  );
}

/** Плавный переход фото в фон экрана — слой «fade» в макете. */
export function Fade({ height = 140, color = '#F4F3F1', top = false }: { height?: number; color?: string; top?: boolean }) {
  const raw = useId();
  const id = 'f' + raw.replace(/[^a-zA-Z0-9]/g, '');
  return (
    <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, height, [top ? 'top' : 'bottom']: 0 }}>
      <Svg width="100%" height="100%">
        <Defs>
          <LinearGradient id={id} x1="0" y1={top ? '1' : '0'} x2="0" y2={top ? '0' : '1'}>
            <Stop offset="0" stopColor={color} stopOpacity={0} />
            <Stop offset="1" stopColor={color} stopOpacity={1} />
          </LinearGradient>
        </Defs>
        <Rect x="0" y="0" width="100%" height="100%" fill={`url(#${id})`} />
      </Svg>
    </View>
  );
}
