import { useSignIn } from '@clerk/expo';
import { useRef, useState } from 'react';
import { ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { Button, c, Problem, T } from './ui';

type Failure = { longMessage?: string; message: string } | null;

/** Sign-in only. The owner's account is made in the Clerk dashboard, so strangers cannot register here. */
export function SignIn() {
  const { signIn } = useSignIn();
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');

  // The keyboard's Enter and the button can both fire; a code only works once.
  const running = useRef(false);
  const run = async (steps: () => Promise<Failure>) => {
    if (running.current) return;
    running.current = true; setBusy(true); setProblem('');
    try {
      const failure = await steps();
      if (failure) setProblem(failure.longMessage ?? failure.message);
    } catch { setProblem('Could not reach the sign-in service. Check your connection and try again.'); }
    finally { running.current = false; setBusy(false); }
  };

  const send = () => run(async () => {
    const started = await signIn.create({ identifier: email.trim() });
    if (started.error) return started.error;
    const mailed = await signIn.emailCode.sendCode();
    if (!mailed.error) setSent(true);
    return mailed.error;
  });

  const verify = () => run(async () => {
    const checked = await signIn.emailCode.verifyCode({ code: code.trim() });
    if (checked.error) return checked.error;
    if (signIn.status !== 'complete') return { message: 'Sign-in needs another step that this app does not support yet.' };
    return (await signIn.finalize()).error;
  });

  return (
    <ScrollView contentContainerStyle={s.page} keyboardShouldPersistTaps="handled">
      <View style={{ gap: 8 }}>
        <T kind="title" role="heading">Night Shift</T>
        <T color={c.dim}>Watches your sites while you sleep, and brings you the fix to approve.</T>
      </View>
      {sent ? (
        <View style={{ gap: 12 }}>
          <T nativeID="code">Code sent to {email.trim()}</T>
          <TextInput key="code" aria-labelledby="code" accessibilityLabel="Code from your email" value={code} onChangeText={setCode} style={[s.input, { letterSpacing: 6 }]}
            keyboardType="number-pad" autoComplete="one-time-code" autoFocus maxLength={6} onSubmitEditing={verify} />
          <Problem>{problem}</Problem>
          <Button label="Sign in" busy={busy} disabled={code.trim().length < 6} onPress={verify} />
          <Button quiet label="Use another email" disabled={busy} onPress={() => { setSent(false); setCode(''); setProblem(''); void signIn.reset(); }} />
        </View>
      ) : (
        <View style={{ gap: 12 }}>
          <T nativeID="email">Email</T>
          <TextInput key="email" aria-labelledby="email" accessibilityLabel="Email" value={email} onChangeText={setEmail} style={s.input}
            keyboardType="email-address" autoCapitalize="none" autoCorrect={false} autoComplete="email" onSubmitEditing={send} />
          <Problem>{problem}</Problem>
          <Button label="Email me a code" busy={busy} disabled={!/^\S+@\S+\.\S+$/.test(email.trim())} onPress={send} />
        </View>
      )}
    </ScrollView>
  );
}

const s = StyleSheet.create({
  page: { flexGrow: 1, justifyContent: 'center', padding: 24, gap: 32, width: '100%', maxWidth: 440, alignSelf: 'center' },
  input: { minHeight: 50, borderRadius: 12, borderWidth: 1, borderColor: c.unknown, backgroundColor: c.raised, color: c.text, paddingHorizontal: 16, fontSize: 17 },
});
