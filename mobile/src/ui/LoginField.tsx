/* Телефон или почта: одно поле, которое помнит оба варианта. */
import { useState } from 'react';
import { Field } from './form';
import { parseLogin, type LoginKind } from '@/data/authText';

export function useLogin() {
  const [kind, setKind] = useState<LoginKind>('phone');
  const [text, setText] = useState({ phone: '+7 ', email: '' });
  return {
    kind, setKind,
    value: text[kind],
    set: (t: string) => setText((o) => ({ ...o, [kind]: t.slice(0, kind === 'phone' ? 22 : 254) })),
    login: parseLogin(kind, text[kind]),
    wrong: kind === 'phone' ? 'Проверьте номер: например, +7 701 123 45 67' : 'Проверьте адрес почты: например, aidar@mail.kz',
  };
}

export function LoginField({ l }: { l: ReturnType<typeof useLogin> }) {
  return l.kind === 'phone'
    ? <Field key="phone" label="Номер телефона" value={l.value} onChangeText={l.set} placeholder="+7 701 123 45 67" keyboardType="phone-pad" textContentType="telephoneNumber" autoComplete="tel" />
    : <Field key="email" label="Электронная почта" value={l.value} onChangeText={l.set} placeholder="aidar@mail.kz" keyboardType="email-address" textContentType="username" autoComplete="email" />;
}
