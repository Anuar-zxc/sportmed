/* Поля для опросов: варианты словами, «таблетки», шаг +/−, поле комментария. */
import { Pressable, TextInput, View } from 'react-native';
import { Glass, Icon, Txt, glass } from './kit';
import { usePalette } from './theme';
import { T } from './tokens';

/** Один ответ из списка. Большие строки — удобно нажать, не целясь. */
export function Choices<K extends string | number>({ items, value, onChange }: { items: { key: K; title: string; sub?: string; disabled?: boolean }[]; value?: K | null; onChange: (k: K) => void }) {
  const P = usePalette();
  return (
    <View style={{ gap: 10 }} accessibilityRole="radiogroup">
      {items.map((it) => {
        const on = it.key === value;
        return (
          <Pressable key={it.key} accessibilityRole="radio" accessibilityLabel={it.title} accessibilityState={{ checked: on, disabled: it.disabled }} disabled={it.disabled} onPress={() => onChange(it.key)}
            style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 18, paddingVertical: 14, minHeight: 58, borderRadius: 22, gap: 12, opacity: it.disabled ? 0.4 : pressed ? 0.8 : 1 }, on ? { backgroundColor: P.inv } : glass(P)]}>
            <View style={{ flex: 1 }}>
              <Txt v="body" style={{ color: on ? P.onInv : P.ink }}>{it.title}</Txt>
              {it.sub ? <Txt v="caption" style={{ color: on ? P.onInv : P.muted }}>{it.sub}</Txt> : null}
            </View>
            {on ? <Icon name="check" size={18} color={P.onInv} /> : null}
          </Pressable>
        );
      })}
    </View>
  );
}

/** Ряд «таблеток»: один или несколько вариантов. */
export function Pills<K extends string | number>({ items, value, onChange }: { items: { key: K; title: string }[]; value: K[]; onChange: (k: K) => void }) {
  const P = usePalette();
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
      {items.map((it) => {
        const on = value.includes(it.key);
        return (
          <Pressable key={it.key} accessibilityRole="checkbox" accessibilityLabel={it.title} accessibilityState={{ checked: on }} onPress={() => onChange(it.key)}
            style={[{ minHeight: 44, minWidth: 44, paddingHorizontal: 16, borderRadius: 22, alignItems: 'center', justifyContent: 'center' }, on ? { backgroundColor: P.inv } : glass(P)]}>
            <Txt v="small" style={{ color: on ? P.onInv : P.ink }}>{it.title}</Txt>
          </Pressable>
        );
      })}
    </View>
  );
}

export function Stepper({ text, label, onMinus, onPlus }: { text: string; label: string; onMinus: () => void; onPlus: () => void }) {
  const P = usePalette();
  const btn = (sign: string, name: string, f: () => void) => (
    <Pressable accessibilityRole="button" accessibilityLabel={name} hitSlop={6} onPress={f} style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: P.chip, alignItems: 'center', justifyContent: 'center' }}><Txt v="h2">{sign}</Txt></Pressable>
  );
  return (
    <Glass radius={26} style={{ padding: 12, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
      {btn('−', `${label}: меньше`, onMinus)}
      <View style={{ flex: 1, alignItems: 'center' }}><Txt v="num22">{text}</Txt><Txt v="caption">{label}</Txt></View>
      {btn('+', `${label}: больше`, onPlus)}
    </Glass>
  );
}

export function Note({ value, onChange, label, placeholder }: { value: string; onChange: (t: string) => void; label: string; placeholder: string }) {
  const P = usePalette();
  return (
    <Glass radius={22} style={{ padding: 16, gap: 6 }}>
      <Txt v="caption" tone="ink">{label}</Txt>
      <TextInput value={value} onChangeText={(t) => onChange(t.slice(0, 500))} multiline placeholder={placeholder} placeholderTextColor={P.muted} accessibilityLabel={label}
        style={[T.text, { color: P.ink, minHeight: 44, padding: 0, textAlignVertical: 'top' }]} />
    </Glass>
  );
}

/** Важное предупреждение: видно в обеих темах. */
export function Alarm({ title, text }: { title: string; text: string }) {
  const P = usePalette();
  return (
    <View accessibilityRole="alert" style={{ backgroundColor: P.inv, borderRadius: 24, padding: 18, gap: 6 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}><Icon name="warn" size={20} color={P.onInv} /><Txt v="body" style={{ color: P.onInv, flex: 1 }}>{title}</Txt></View>
      <Txt v="caption" style={{ color: P.onInv }}>{text}</Txt>
    </View>
  );
}
