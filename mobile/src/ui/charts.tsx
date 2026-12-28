/* Графики на градиенте (экраны C2): линия с полосой личной нормы или столбики. Белые, как в макете. */
import { useState } from 'react';
import { View } from 'react-native';
import Svg, { Circle, Polyline, Rect } from 'react-native-svg';
import { Txt } from './kit';

type P = { values: number[]; days: string[]; norm?: [number, number]; kind?: 'line' | 'bars'; height?: number };

export function GradientChart({ values, days, norm, kind = 'line', height = 120 }: P) {
  const [w, setW] = useState(342);
  if (!values.length) return null;
  const lo = Math.min(...values, ...(norm ?? [])), hi = Math.max(...values, ...(norm ?? []));
  const pad = (hi - lo) * 0.6 || 1;
  const min = kind === 'bars' ? 0 : lo - pad, max = hi + pad * (kind === 'bars' ? 0.2 : 1);
  const y = (v: number) => height - ((v - min) / (max - min)) * height;
  const n = values.length;
  const x = (i: number) => (kind === 'bars' ? (w / n) * (i + 0.5) : n === 1 ? w / 2 : 12 + (i * (w - 24)) / (n - 1));
  return (
    <View onLayout={(e) => setW(e.nativeEvent.layout.width)} style={{ gap: 20 }}>
      <Svg width={w} height={height} accessibilityLabel="График по дням">
        {norm ? <Rect x={0} y={y(norm[1])} width={w} height={y(norm[0]) - y(norm[1])} rx={10} fill="#FFFFFF" fillOpacity={0.18} /> : null}
        {kind === 'line' ? (
          <>
            <Polyline points={values.map((v, i) => `${x(i)},${y(v)}`).join(' ')} fill="none" stroke="#FFFFFF" strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" />
            {values.map((v, i) => <Circle key={i} cx={x(i)} cy={y(v)} r={i === n - 1 ? 7 : 4} fill="#FFFFFF" />)}
          </>
        ) : (
          values.map((v, i) => {
            const bw = Math.min(26, (w / n) * 0.55);
            return <Rect key={i} x={x(i) - bw / 2} y={y(v)} width={bw} height={height - y(v)} rx={8} fill="#FFFFFF" fillOpacity={i === n - 1 ? 1 : 0.45} />;
          })
        )}
      </Svg>
      <View style={{ flexDirection: 'row', justifyContent: days.length === 1 ? 'center' : 'space-between' }}>
        {days.map((d, i) => <Txt key={i} v="caption" white>{d}</Txt>)}
      </View>
    </View>
  );
}
