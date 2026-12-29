import type { ReactNode } from 'react';
import { ActivityIndicator, Platform, Pressable, StyleSheet, Text, type TextProps } from 'react-native';

export const c = { night: '#0E1420', raised: '#18202F', line: '#2A3447', text: '#EEF1F6', dim: '#9AA6BA', lamp: '#F2B84B', ink: '#1B1405', up: '#6FD3A0', down: '#FF8A78', unknown: '#77839A' };
export const mono = Platform.select({ android: 'monospace', ios: 'Menlo', default: 'monospace' });

const sizes = { title: { fontSize: 26, lineHeight: 32, fontWeight: '700' }, head: { fontSize: 18, lineHeight: 24, fontWeight: '600' }, body: { fontSize: 16, lineHeight: 23 }, small: { fontSize: 14, lineHeight: 20 } } as const;

export function T({ kind = 'body', color = c.text, style, ...rest }: TextProps & { kind?: keyof typeof sizes; color?: string }) {
  return <Text {...rest} style={[sizes[kind], { color }, style]} />;
}

export function Button({ label, onPress, quiet, busy, disabled }: { label: string; onPress: () => void; quiet?: boolean; busy?: boolean; disabled?: boolean }) {
  const off = busy || disabled;
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ disabled: !!off, busy: !!busy }} disabled={off} onPress={onPress}
      style={({ pressed }) => [s.button, quiet ? s.quiet : s.loud, { opacity: off ? 0.5 : pressed ? 0.8 : 1 }]}>
      {busy ? <ActivityIndicator color={quiet ? c.text : c.ink} /> : <T style={{ fontWeight: '600' }} color={quiet ? c.text : c.ink}>{label}</T>}
    </Pressable>
  );
}

export function Problem({ children }: { children: ReactNode }) {
  return children ? <T kind="small" color={c.down} accessibilityLiveRegion="polite" role="alert">{children}</T> : null;
}

export function ago(at: number, now = Date.now()) {
  const m = Math.floor((now - at) / 60_000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  if (m < 60 * 24) return `${Math.floor(m / 60)} h ago`;
  return new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

/** The server writes its refusals for people to read. Anything else gets a plain fallback. */
export function reason(error: unknown, fallback: string) {
  const data = (error as { data?: unknown } | null)?.data;
  return typeof data === 'string' ? data : fallback;
}

const s = StyleSheet.create({
  button: { minHeight: 50, borderRadius: 12, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 20, flexGrow: 1 },
  loud: { backgroundColor: c.lamp },
  quiet: { borderWidth: 1, borderColor: c.line, backgroundColor: c.raised },
});
