import { useState } from 'react';
import { Linking, Platform, Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Alert } from '../components/feedback';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as Location from 'expo-location';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, errMsg } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { LANGS, type Lang } from '../i18n';
import { Button, Card, Screen, Sheet, s } from '../components/ui';
import { LegalLinks } from '../components/LegalLinks';
import { Chips, Field, TrustBadge, type Trust } from '../components/widgets';
import { registerIosPushNotifications } from '../notifications/push';
import { useLoader } from '../components/GlobalLoader';
import { colors, fonts, TAP } from '../theme';

const HOURS = [6, 8, 10, 12, 16, 18, 20].map((h) => ({ value: String(h), label: `${h}:00` }));
type Section = 'profile' | 'language' | 'pin' | null;

export default function Settings() {
  const { user, updateUser, logout, t } = useAuth();
  const withLoader = useLoader();
  const router = useRouter();
  const qc = useQueryClient();
  const { mustChange } = useLocalSearchParams<{ mustChange?: string }>();
  const [section, setSection] = useState<Section>(null);
  const [fullName, setFullName] = useState(user?.fullName ?? '');
  const [pinCode, setPinCode] = useState('');
  const [pin, setPin] = useState('');
  const [pinAgain, setPinAgain] = useState('');
  const [pinCodeSent, setPinCodeSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notificationsBusy, setNotificationsBusy] = useState(false);
  const [confirmLogout, setConfirmLogout] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const profile = useQuery({ queryKey: ['profile'], queryFn: async () => (await api.get<{ user: { hasPin: boolean }; trust: Trust; collector: { verified: boolean; groups: number; completedPayouts: number; confirmedPayouts: number } | null }>('/auth/profile')).data });

  const patch = async (body: Record<string, unknown>) => {
    try {
      const { data } = await api.post('/auth/update-profile', body);
      await updateUser(data.user);
      setFullName(data.user.fullName);
      qc.invalidateQueries({ queryKey: ['profile'] });
    } catch (e) { Alert.alert('Error', errMsg(e)); }
  };

  const sendPinCode = async () => {
    setBusy(true);
    try {
      const { data } = await api.post<{ email: string }>('/auth/request-pin-change');
      setPinCodeSent(true);
      Alert.alert('Code sent', `We sent a PIN confirmation code to ${data.email}.`);
    } catch (e) { Alert.alert('Error', errMsg(e)); } finally { setBusy(false); }
  };

  const savePin = async () => {
    if (pin !== pinAgain) return Alert.alert('PINs do not match', 'Enter the same 4-digit PIN in both fields.');
    setBusy(true);
    try {
      await api.post('/auth/change-pin', { code: pinCode, newPin: pin });
      await updateUser({ hasPin: true });
      setPinCode(''); setPin(''); setPinAgain(''); setPinCodeSent(false);
      qc.invalidateQueries({ queryKey: ['profile'] });
      Alert.alert('PIN saved', 'Your PIN has been set securely.');
      if (mustChange) router.replace('/dashboard');
    } catch (e) { Alert.alert('Error', errMsg(e)); } finally { setBusy(false); }
  };

  const saveLocation = async () => {
    const perm = await Location.requestForegroundPermissionsAsync();
    if (!perm.granted) return Alert.alert('Location needed', 'Allow location so food pools can work out the delivery distance.');
    const pos = await Location.getCurrentPositionAsync({});
    await patch({ locationLat: pos.coords.latitude, locationLng: pos.coords.longitude, locationLabel: 'My location' });
    Alert.alert('Saved', 'Your location was saved.');
  };

  const enableNotifications = async () => {
    setNotificationsBusy(true);
    try {
      const token = await registerIosPushNotifications();
      if (token) Alert.alert('Notifications enabled', 'ÀJỌ can now send payment and payout alerts to this iPhone.');
      else Alert.alert('Notifications are off', 'Allow ÀJỌ notifications in iPhone Settings to receive payment and payout alerts.');
    } catch (error) {
      Alert.alert('Could not enable notifications', error instanceof Error ? error.message : errMsg(error));
    } finally {
      setNotificationsBusy(false);
    }
  };

  const confirmAndLogout = async () => {
    setLoggingOut(true);
    try {
      await withLoader(async () => {
        await logout();
        router.replace('/');
      });
    } catch (error) {
      Alert.alert('Could not log out', error instanceof Error ? error.message : 'Please try again.');
    } finally {
      setLoggingOut(false);
      setConfirmLogout(false);
    }
  };

  const hasPin = profile.data?.user.hasPin ?? user?.hasPin;
  const needsLocation = user?.role === 'COLLECTOR' || user?.role === 'TRANSPORTER';
  const toggle = (target: Exclude<Section, null>) => setSection((active) => active === target ? null : target);
  const accordion = (target: Exclude<Section, null>, title: string, icon: React.ComponentProps<typeof Ionicons>['name'], summary?: string) => {
    const expanded = section === target;
    return (
      <Pressable
        onPress={() => toggle(target)}
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        style={{ minHeight: TAP + 8, flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 16, paddingVertical: 12, backgroundColor: colors.card, borderRadius: 16, borderWidth: 1.5, borderColor: expanded ? colors.zobo : colors.cocoa }}
      >
        <Ionicons name={icon} size={24} color={colors.zobo} />
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={{ color: colors.text, fontSize: 17, fontFamily: fonts.bodyBold }}>{title}</Text>
          {summary ? <Text style={s.muted} numberOfLines={1}>{summary}</Text> : null}
        </View>
        <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} size={20} color={colors.cocoa} />
      </Pressable>
    );
  };

  return (
    <Screen>
      <Text style={s.muted}>Choose a section to view or edit your settings.</Text>

      {accordion('profile', 'Profile', 'person-circle-outline', user?.fullName)}
      {section === 'profile' && (
        <Card style={{ gap: 12, marginTop: -8 }}>
          <Text style={s.h3}>Personal details</Text>
          <Field label="Full name" value={fullName} onChangeText={setFullName} maxLength={100} />
          <Text style={s.muted}>Email: {user?.email ?? 'Not provided'}</Text>
          <Text style={s.muted}>Phone: {user?.phoneNumber ?? 'Not provided'}{user?.accountType === 'ASSISTED' ? ' · managed by your collector' : ''}</Text>
          <Button title="Save profile" onPress={() => patch({ fullName: fullName.trim() })} disabled={fullName.trim().length < 2 || fullName.trim() === user?.fullName} />
          <TrustBadge trust={profile.data?.trust} />
          {profile.data?.collector && <Text style={s.muted}>{profile.data.collector.verified ? '✅ Verified collector' : 'Collector awaiting approval'} · {profile.data.collector.groups} group(s) · {profile.data.collector.confirmedPayouts}/{profile.data.collector.completedPayouts} payouts confirmed</Text>}
          <Text style={s.h3}>Reminders</Text>
          <Chips value={String(user?.reminderHour ?? 8)} onChange={(v) => patch({ reminderHour: Number(v) })} options={HOURS} />
          {Platform.OS === 'ios' && (
            <View style={{ gap: 8 }}>
              <Text style={s.h3}>Notifications</Text>
              <Text style={s.muted}>Receive payment-due, missed-payment, payout and verification alerts on this iPhone.</Text>
              <Button title="Enable iOS notifications" variant="outline" onPress={enableNotifications} loading={notificationsBusy} />
              <Button title="Open iPhone notification settings" variant="outline" onPress={() => Linking.openSettings()} />
            </View>
          )}
          {needsLocation && (
            <View style={{ gap: 8 }}>
              <Text style={s.h3}>Location</Text>
              <Text style={s.muted}>{user?.role === 'COLLECTOR' ? 'Used as the food collection hub.' : 'Used to find nearby delivery jobs.'}</Text>
              <Button title="Use my current location" variant="outline" onPress={saveLocation} />
            </View>
          )}
        </Card>
      )}

      {accordion('language', 'Languages', 'language-outline', LANGS.find((language) => language.code === user?.preferredLanguage)?.label)}
      {section === 'language' && (
        <Card style={{ gap: 10, marginTop: -8 }}>
          <Text style={s.h3}>{t('language')}</Text>
          <Chips<Lang> value={(user?.preferredLanguage ?? 'EN') as Lang} onChange={(v) => patch({ preferredLanguage: v })} options={LANGS.map((l) => ({ value: l.code, label: l.label }))} />
          <Text style={s.muted}>Yorùbá, Hausa and Igbo texts are still being reviewed by native speakers.</Text>
        </Card>
      )}

      {accordion('pin', hasPin ? 'Set or update PIN' : 'Set your PIN', 'lock-closed-outline', hasPin ? 'A PIN is set for money actions' : 'Protect money actions with a PIN')}
      {section === 'pin' && (
        <Card style={{ gap: 10, marginTop: -8 }}>
          <Text style={s.body}>{mustChange ? 'Set your personal PIN to continue.' : 'We will email you a one-time code before you set or change your PIN.'}</Text>
          {!pinCodeSent ? (
            <Button title="Send code to my email" variant="accent" onPress={sendPinCode} loading={busy} disabled={!user?.email} />
          ) : (
            <>
              <Field label="6-digit email code" value={pinCode} onChangeText={(value) => setPinCode(value.replace(/\D/g, ''))} keyboardType="number-pad" maxLength={6} />
              <Field label="New 4-digit PIN" value={pin} onChangeText={(value) => setPin(value.replace(/\D/g, ''))} keyboardType="number-pad" secure maxLength={4} />
              <Field label="Confirm new PIN" value={pinAgain} onChangeText={(value) => setPinAgain(value.replace(/\D/g, ''))} keyboardType="number-pad" secure maxLength={4} />
              <Button title="Save PIN" onPress={savePin} loading={busy} disabled={pinCode.length !== 6 || pin.length !== 4 || pinAgain.length !== 4} />
              <Pressable onPress={sendPinCode}><Text style={{ ...s.body, color: colors.zobo, fontFamily: fonts.bodyBold }}>Send a new code</Text></Pressable>
            </>
          )}
          {!user?.email && <Text style={{ color: colors.red, fontFamily: fonts.bodyBold }}>Add an email to your account before setting or changing your PIN.</Text>}
        </Card>
      )}

      <Pressable
        onPress={() => router.push('/financial-assistance')}
        accessibilityRole="button"
        style={{ minHeight: TAP + 8, flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 16, paddingVertical: 12, backgroundColor: colors.card, borderRadius: 16, borderWidth: 1.5, borderColor: colors.cocoa }}
      >
        <Ionicons name="people-circle-outline" size={24} color={colors.zobo} />
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={{ color: colors.text, fontSize: 17, fontFamily: fonts.bodyBold }}>Become a financial assistant</Text>
          <Text style={s.muted}>Apply, set your fee, or find help</Text>
        </View>
        <Ionicons name="chevron-forward" size={20} color={colors.cocoa} />
      </Pressable>

      <Button title={t('logout')} variant="danger" onPress={() => setConfirmLogout(true)} />
      <Sheet title={t('logout')} visible={confirmLogout} onClose={() => { if (!loggingOut) setConfirmLogout(false); }}>
        <Card style={{ borderColor: colors.border }}>
          <Text style={s.h3}>Are you sure you want to log out?</Text>
          <Text style={s.muted}>You will need to log in again to access your account.</Text>
          <View style={{ gap: 8, marginTop: 8 }}>
            <Button title={t('logout')} variant="danger" onPress={confirmAndLogout} loading={loggingOut} />
            <Button title="Cancel" variant="outline" onPress={() => setConfirmLogout(false)} disabled={loggingOut} />
          </View>
        </Card>
      </Sheet>
      <LegalLinks />
    </Screen>
  );
}
