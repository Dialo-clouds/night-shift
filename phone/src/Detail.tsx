import { useMutation } from 'convex/react';
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { api } from './config';
import { label, type Incident } from './Home';
import { ago, Button, c, mono, Problem, reason, T } from './ui';

export function Detail({ incident: i, now, back }: { incident: Incident; now: number; back: () => void }) {
  const decide = useMutation(api.app.decide);
  const [busy, setBusy] = useState<'approved' | 'rejected' | null>(null);
  const [problem, setProblem] = useState('');
  const { fix } = i;
  const say = async (decision: 'approved' | 'rejected') => {
    setBusy(decision); setProblem('');
    // The digest names the exact version on this screen, so a changed fix can never be approved by accident.
    try { await decide({ incident: i.id, digest: fix!.digest, decision }); }
    catch (e) { setProblem(reason(e, 'That did not go through. Check your connection and try again.')); }
    finally { setBusy(null); }
  };
  const { word, color } = label(i);
  return (
    <ScrollView contentContainerStyle={s.page}>
      <View style={{ alignSelf: 'flex-start' }}><Button quiet label="Back" onPress={back} /></View>
      <View style={{ gap: 6 }}>
        <T kind="title" role="heading">{i.site}</T>
        <T color={color}>{word}</T>
        <T>{i.reason}</T>
        <T kind="small" color={c.dim}>Started {ago(i.openedAt, now)}{i.resolvedAt ? `, back up ${ago(i.resolvedAt, now)}` : ''}</T>
      </View>
      {!fix && <T color={c.dim}>There is no proposed fix for this problem.</T>}
      {fix && (
        <View style={{ gap: 12 }}>
          <T kind="head" role="heading">{fix.status === 'fix_ready' ? 'What went wrong' : fix.status === 'not_code' ? 'This is not a code problem' : 'No safe fix found'}</T>
          <T>{fix.cause}</T>
          {fix.diff ? (
            <>
              <T kind="head" role="heading">The change</T>
              <ScrollView horizontal style={s.diff} contentContainerStyle={{ padding: 12 }}>
                <View>
                  {fix.diff.trimEnd().split('\n').filter((l) => !/^(diff|index|---)/.test(l)).map((l, n) => (
                    <T key={n} kind="small" selectable style={{ fontFamily: mono, fontSize: 13 }}
                      color={l.startsWith('+++') ? c.text : l.startsWith('+') ? c.up : l.startsWith('-') ? c.down : c.dim}>{l.replace(/^\+\+\+ b\//, '') || ' '}</T>
                  ))}
                </View>
              </ScrollView>
            </>
          ) : null}
          {fix.status === 'fix_ready' && !fix.decision && (
            <>
              <T kind="small" color={c.dim}>Approve saves this change on its own branch on your computer. It does not touch your live site.</T>
              <View style={{ flexDirection: 'row', gap: 12 }}>
                <Button quiet label="Reject" busy={busy === 'rejected'} disabled={!!busy} onPress={() => void say('rejected')} />
                <Button label="Approve" busy={busy === 'approved'} disabled={!!busy} onPress={() => void say('approved')} />
              </View>
            </>
          )}
          {fix.decision === 'approved' && <T color={c.up}>{fix.branch ? `Approved. Saved on ${fix.branch}.` : 'Approved. Your computer will save it when it is next on.'}</T>}
          {fix.decision === 'rejected' && <T color={c.dim}>You rejected this fix.</T>}
          <Problem>{problem}</Problem>
        </View>
      )}
    </ScrollView>
  );
}

const s = StyleSheet.create({
  page: { padding: 20, gap: 24, width: '100%', maxWidth: 640, alignSelf: 'center' },
  diff: { backgroundColor: c.raised, borderRadius: 12, borderWidth: 1, borderColor: c.line, flexGrow: 0 },
});
