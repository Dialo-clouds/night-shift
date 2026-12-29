import { ClerkProvider, useAuth } from '@clerk/expo';
import { tokenCache } from '@clerk/expo/token-cache';
import { ConvexReactClient, useConvexAuth, useMutation, useQuery } from 'convex/react';
import { ConvexProviderWithClerk } from 'convex/react-clerk';
import { StatusBar } from 'expo-status-bar';
import { Component, useEffect, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, BackHandler, ScrollView, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { api, CLERK_KEY, CONVEX_URL } from './src/config';
import { Detail } from './src/Detail';
import { Home } from './src/Home';
import { alertToken } from './src/push';
import { SignIn } from './src/SignIn';
import { Button, c, reason, T } from './src/ui';

const convex = new ConvexReactClient(CONVEX_URL, { unsavedChangesWarning: false });

function Wait() {
  return <View style={{ flex: 1, justifyContent: 'center' }}><ActivityIndicator size="large" color={c.lamp} accessibilityLabel="Loading" /></View>;
}

/** The server refuses everyone but the owner. This turns that refusal into a screen instead of a crash. */
class Refused extends Component<{ children: ReactNode }, { error: unknown }> {
  state = { error: null as unknown };
  static getDerivedStateFromError(error: unknown) { return { error }; }
  render() { return this.state.error ? <Locked error={this.state.error} retry={() => this.setState({ error: null })} /> : this.props.children; }
}

function Locked({ error, retry }: { error: unknown; retry: () => void }) {
  const { userId, signOut } = useAuth();
  return (
    <ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', padding: 24, gap: 16, width: '100%', maxWidth: 440, alignSelf: 'center' }}>
      <T kind="title" role="heading">{reason(error, 'Something went wrong')}</T>
      <T color={c.dim}>Night Shift opens for its owner only. If that is you, add this account ID to the server settings:</T>
      <T selectable>{userId}</T>
      <Button label="Try again" onPress={retry} />
      <Button quiet label="Sign out" onPress={() => void signOut()} />
    </ScrollView>
  );
}

function Watch() {
  const { signOut } = useAuth();
  const data = useQuery(api.app.overview);
  const saveDevice = useMutation(api.app.saveDevice);
  const removeDevice = useMutation(api.app.removeDevice);
  const [openId, setOpenId] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now());
  const [notice, setNotice] = useState('');
  const token = useRef<string | null>(null);
  const ready = !!data;

  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(t); }, []);
  useEffect(() => {
    if (!openId) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { setOpenId(null); return true; });
    return () => sub.remove();
  }, [openId]);
  useEffect(() => {
    if (!ready) return;
    void (async () => {
      try {
        token.current = await alertToken();
        if (token.current) await saveDevice({ token: token.current });
        else setNotice('Alerts are off on this device.');
      } catch { setNotice('Alerts could not be switched on. The app still works.'); }
    })();
  }, [ready, saveDevice]);

  const leave = async () => {
    if (token.current) await removeDevice({ token: token.current }).catch(() => {});
    await signOut();
  };
  if (!data) return <Wait />;
  const open = data.incidents.find((i) => i.id === openId);
  return open ? <Detail incident={open} now={now} back={() => setOpenId(null)} /> : <Home data={data} now={now} notice={notice} open={(i) => setOpenId(i.id)} signOut={() => void leave()} />;
}

function Gate() {
  const { isLoaded, isSignedIn } = useAuth();
  const { isLoading, isAuthenticated } = useConvexAuth();
  if (!isLoaded || (isSignedIn && isLoading)) return <Wait />;
  if (!isSignedIn) return <SignIn />;
  return isAuthenticated ? <Refused><Watch /></Refused> : <Locked error={{ data: 'The server did not accept this sign-in' }} retry={() => {}} />;
}

export default function App() {
  return (
    <ClerkProvider publishableKey={CLERK_KEY} tokenCache={tokenCache}>
      <ConvexProviderWithClerk client={convex} useAuth={useAuth}>
        <SafeAreaProvider>
          <SafeAreaView style={{ flex: 1, backgroundColor: c.night }}>
            <StatusBar style="light" />
            <Gate />
          </SafeAreaView>
        </SafeAreaProvider>
      </ConvexProviderWithClerk>
    </ClerkProvider>
  );
}
