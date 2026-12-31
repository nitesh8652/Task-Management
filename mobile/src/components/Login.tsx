import { LogIn } from 'lucide-react-native';
import { useState } from 'react';
import { KeyboardAvoidingView, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { api } from '../lib/api';
import { useSession } from '../lib/session';
import { useColors } from '../lib/theme';
import type { User } from '../lib/types';
import { useSubmit } from '../lib/useSubmit';
import { ThemeSwitch } from './ThemeSwitch';
import { Button, ErrorMessage, Field, Logo, Txt } from './ui';

export function Login() {
  const c = useColors();
  const { start } = useSession();
  const [login, setLogin] = useState('');
  const [password, setPassword] = useState('');
  const { submit, busy, error } = useSubmit(async () => {
    await start(await api.post<{ user: User; token: string }>('/auth/mobile/login', { login, password }));
  });
  const ready = Boolean(login.trim() && password);
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.canvas }}>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1, padding: 16, paddingVertical: 24 }}>
          <View style={{ width: 224, alignSelf: 'center' }}><ThemeSwitch /></View>
          <View style={{ width: '100%', maxWidth: 448, alignSelf: 'center', marginVertical: 'auto', paddingVertical: 32, gap: 16 }}>
            <Logo size={44} />
            <View style={{ gap: 8, marginTop: 8, marginBottom: 16 }}>
              <Txt accessibilityRole="header" weight="semibold" size={24}>Log in to your tasks</Txt>
              <Txt size={16} color={c.muted}>Use the email or name, and the password, your admin gave you.</Txt>
            </View>
            <Field label="Email or name" autoCapitalize="none" autoCorrect={false} autoComplete="username" value={login} onChangeText={setLogin} />
            <Field label="Password" secureTextEntry autoCapitalize="none" autoComplete="current-password" value={password} onChangeText={setPassword}
              returnKeyType="go" onSubmitEditing={() => { if (ready) submit(); }} />
            <ErrorMessage>{error}</ErrorMessage>
            <Button icon={LogIn} busy={busy} disabled={!ready} onPress={submit}>Log in</Button>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
