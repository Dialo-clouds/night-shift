import type { FunctionReturnType } from 'convex/server';
import { ScrollView, Pressable, StyleSheet, View } from 'react-native';
import type { api } from './config';
import { ago, Button, c, T } from './ui';

export type Overview = FunctionReturnType<typeof api.app.overview>;
export type Site = Overview['sites'][number];
export type Incident = Overview['incidents'][number];

const STALE = 5 * 60_000;

function stateOf(site: Site, now: number) {
  const last = site.checks.at(-1);
  if (!last) return { color: c.unknown, word: 'No checks yet' };
  if (now - last.at > STALE) return { color: c.unknown, word: `Last checked ${ago(last.at, now)}` };
  if (last.state === 'up') return { color: c.up, word: `Up · ${last.ms} ms` };
  return last.state === 'down' ? { color: c.down, word: 'Down' } : { color: c.unknown, word: 'Could not check' };
}

export function label(i: Incident) {
  if (i.fix?.status === 'fix_ready' && !i.fix.decision) return { word: 'Fix ready for you', color: c.lamp };
  if (!i.resolvedAt) return { word: 'Down now', color: c.down };
  return { word: 'Back up', color: c.up };
}

export function Home({ data, now, open, signOut, notice }: { data: Overview; now: number; open: (i: Incident) => void; signOut: () => void; notice: string }) {
  const bad = data.sites.filter((s) => s.checks.at(-1)?.state === 'down').length;
  const stale = data.sites.filter((s) => now - (s.checks.at(-1)?.at ?? 0) > STALE).length;
  const waiting = data.incidents.filter((i) => label(i).color === c.lamp).length;
  const headline = !data.sites.length ? 'No sites to watch yet' : bad ? `${bad} of ${data.sites.length} sites down` : stale ? 'Checks have stopped coming in' : `All ${data.sites.length} sites are up`;
  return (
    <ScrollView contentContainerStyle={s.page}>
      <View style={{ gap: 4 }}>
        <T kind="title" role="heading">{headline}</T>
        <T color={c.dim}>{waiting ? `${waiting} ${waiting === 1 ? 'fix is' : 'fixes are'} waiting for you.` : 'Nothing needs you right now.'}</T>
        {notice ? <T kind="small" color={c.dim}>{notice}</T> : null}
      </View>
      <View style={s.group}>
        {data.sites.map((site, n) => {
          const { color, word } = stateOf(site, now);
          return (
            <View key={site.id} style={[s.row, n > 0 && s.rule]}>
              <View style={s.between}><T style={{ fontWeight: '600', flexShrink: 1 }}>{site.name}</T><T kind="small" color={color}>{word}</T></View>
              <View style={s.strip} accessible accessibilityLabel={`${site.checks.filter((k) => k.state === 'up').length} of the last ${site.checks.length} checks passed`}>
                {site.checks.slice(-40).map((k) => <View key={k.at} style={[s.tick, { backgroundColor: c[k.state], height: k.state === 'up' ? 14 : 22 }]} />)}
              </View>
            </View>
          );
        })}
      </View>
      <View style={{ gap: 12 }}>
        <T kind="head" role="heading">Problems</T>
        {!data.incidents.length && <T color={c.dim}>None so far. If a site fails three checks in a row, it shows up here.</T>}
        {data.incidents.map((i) => {
          const { word, color } = label(i);
          return (
            <Pressable key={i.id} accessibilityRole="button" onPress={() => open(i)} style={({ pressed }) => [s.group, s.row, pressed && { borderColor: c.dim }]}>
              <View style={s.between}><T style={{ fontWeight: '600', flexShrink: 1 }}>{i.site}</T><T kind="small" color={color}>{word}</T></View>
              <T kind="small" color={c.dim} numberOfLines={2}>{i.reason}</T>
              <T kind="small" color={c.dim}>{ago(i.openedAt, now)}</T>
            </Pressable>
          );
        })}
      </View>
      <Button quiet label="Sign out" onPress={signOut} />
    </ScrollView>
  );
}

const s = StyleSheet.create({
  page: { padding: 20, gap: 28, width: '100%', maxWidth: 640, alignSelf: 'center' },
  group: { backgroundColor: c.raised, borderRadius: 14, borderWidth: 1, borderColor: c.line },
  row: { padding: 16, gap: 8 },
  rule: { borderTopWidth: 1, borderTopColor: c.line },
  between: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: 12, flexWrap: 'wrap' },
  strip: { flexDirection: 'row', alignItems: 'flex-end', gap: 2, height: 22 },
  tick: { flex: 1, maxWidth: 10, borderRadius: 1 },
});
