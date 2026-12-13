import { useState, type ComponentProps } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';
import { format } from 'date-fns';
import { api, errMsg, money } from '../../api/client';
import { useAuth } from '../../auth/AuthContext';
import { Card, Loading, Screen, StatusBadge, s } from '../../components/ui';
import { ReadAloud, SectionTitle } from '../../components/widgets';
import { ReadOnlyBanner, StatusCard } from '../../components/igba';
import { GroupActionSheet } from '../../components/GroupActions';
import { fmt, noticeIcon, noticeText, useNotices } from '../../components/NotificationBell';
import { GroupJoinRequestCard, useGroupJoinRequests } from '../../components/GroupJoinRequests';
import { DashboardCarousel } from '../../components/DashboardCarousel';
import { colors, fonts, TAP } from '../../theme';
import AdminDashboard from '../../components/AdminDashboardOverview';



const initials = (name?: string) => (name ?? '').split(' ').filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join('');
type QuickActionItem = { label: string; icon: ComponentProps<typeof Ionicons>['name']; onPress: () => void };

function QuickAction({ label, icon, onPress }: QuickActionItem) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={{ width: '25%', alignItems: 'center', gap: 6, paddingHorizontal: 4, paddingVertical: 4 }}
    >
      <View style={{ width: 52, height: 52, borderRadius: 15, backgroundColor: colors.card, borderWidth: 1.5, borderColor: colors.cocoa, alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name={icon} size={24} color={colors.primary} />
      </View>
      <Text style={{ color: colors.text, fontFamily: fonts.bodyBold, fontSize: 11, lineHeight: 14, textAlign: 'center' }} numberOfLines={2}>{label}</Text>
    </Pressable>
  );
}

const transactionTypes: Record<string, string> = {
  CONTRIBUTION: 'Contribution',
  RELEASE: 'Payout',
  REFUND: 'Refund',
  COMMISSION: 'Commission',
  ADJUSTMENT: 'Adjustment',
};
const transactionPurposes: Record<string, string> = {
  AJO: 'Àjọ savings',
  CCGB: 'Food pool',
  SETTLEMENT_FUND: 'Apprenticeship fund',
};
interface Transaction {
  id: string;
  type: string;
  purposeType: string;
  amount: string;
  status: string;
  createdAt: string;
}
const transactionDate = (date: string) => format(new Date(date), 'd MMM yyyy');

// Ilé: who you are, what needs you today, and your groups.
export default function Home() {
  const { user } = useAuth();
  return user?.role === 'ADMIN' ? <AdminDashboard /> : <MemberHome />;
}

function MemberHome() {
  const { user, t } = useAuth();
  const router = useRouter();
  const [amountsVisible, setAmountsVisible] = useState(true);
  const [actionGroup, setActionGroup] = useState<{ id: string; name: string; adminId: string } | null>(null);

  const ajo = useNotices();
  const joinRequests = useGroupJoinRequests();
  const groups = useQuery({ queryKey: ['my-groups'], queryFn: async () => (await api.get<{ groups: { id: string; name: string; adminId: string }[] }>('/groups/mine')).data.groups });
  const profile = useQuery({ queryKey: ['profile'], queryFn: async () => (await api.get<{ user: { walletBalance: number; hasPin: boolean }; trust: { label: string; onTimePct: number } }>('/auth/profile')).data });
  const transactions = useQuery({ queryKey: ['my-transactions'], queryFn: async () => (await api.get<{ entries: Transaction[] }>('/ledger/mine/recent')).data.entries });

  const consents = useQuery({ queryKey: ['consent-mine'], queryFn: async () => (await api.get<{ required: { type: string; groupId: string | null; reason: string }[] }>('/consent/mine')).data.required });
  if (ajo.isLoading && groups.isLoading) return <Loading />;
  const notices = ajo.data?.notifications ?? [];
  const firstDue = notices.find((n) => n.kind === 'DUE' || n.kind === 'MISSED');
  const spoken = firstDue
    ? t('speakDue', { amount: money(firstDue.amount!, firstDue.currency), date: fmt(firstDue.dueAt), pool: firstDue.poolTitle })
    : t('speakNoDue');
  const isCollector = user?.role === 'COLLECTOR' || user?.role === 'ADMIN';
  const isFacilitator = isCollector || user?.role === 'FACILITATOR' || !!groups.data?.some((group) => group.adminId === user?.id);
  const isBoard = user?.role === 'BOARD_MEMBER' || user?.role === 'ADMIN';
  const needSign = consents.data?.[0];
  const quickActions: QuickActionItem[] = [];
  if (isCollector) quickActions.push({ label: t('collectorTools'), icon: 'build-outline', onPress: () => router.push('/collector') });
  if (isFacilitator) quickActions.push({ label: t('ib_facilitator'), icon: 'people-outline', onPress: () => router.push('/facilitator') });
  if (isBoard) quickActions.push({ label: t('ib_trustBoard'), icon: 'shield-checkmark-outline', onPress: () => router.push('/trust') });
  quickActions.push({ label: t('ib_myApprenticeship'), icon: 'school-outline', onPress: () => router.push('/igba') });
  quickActions.push({ label: t('ib_feePreview'), icon: 'cash-outline', onPress: () => router.push('/fees') });
  if (user?.role === 'TRANSPORTER') quickActions.push({ label: 'Delivery centre', icon: 'car-outline', onPress: () => router.push('/jobs') });
  quickActions.push({ label: t('disputes'), icon: 'alert-circle-outline', onPress: () => router.push('/disputes') });

  return (
    <Screen>
      <View style={s.row}>
        <View style={{ width: 52, height: 52, borderRadius: 26, backgroundColor: colors.orange, borderWidth: 2, borderColor: colors.cocoa, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ fontFamily: fonts.display, fontSize: 17, color: colors.cocoa }}>{initials(user?.fullName)}</Text>
        </View>
        <View style={{ flex: 1 }}>
          <Text style={s.muted}>{t('hello', { name: '' }).replace(/,\s*$/, ',')}</Text>
          <Text style={s.h1} numberOfLines={1}>{user?.fullName.split(' ')[0] ?? ''}</Text>
        </View>
        <ReadAloud text={spoken} />
        <Pressable onPress={() => router.push('/settings')} style={{ minWidth: TAP, minHeight: TAP, alignItems: 'center', justifyContent: 'center' }} accessibilityLabel={t('settings')}><Ionicons name="settings-outline" size={24} color={colors.cocoa} /></Pressable>
      </View>

      <Card style={{ backgroundColor: colors.cocoaNight, borderColor: colors.cocoaNight }}>
        <View style={s.row}>
          <Text style={{ color: colors.cream, fontFamily: fonts.body, fontSize: 14 }}>{t('wallet')}</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={amountsVisible ? 'Hide balance and transaction amounts' : 'Show balance and transaction amounts'}
            onPress={() => setAmountsVisible((visible) => !visible)}
            style={{ minWidth: TAP, minHeight: TAP, alignItems: 'center', justifyContent: 'center' }}
          >
            <Ionicons name={amountsVisible ? 'eye-outline' : 'eye-off-outline'} size={22} color={colors.cream} />
          </Pressable>
        </View>
        <Text style={{ color: colors.gold, fontFamily: fonts.mono, fontSize: 32 }}>
          {amountsVisible ? money(profile.data?.user.walletBalance ?? 0) : '••••••'}
        </Text>
        <View style={{ flexDirection: 'row', gap: 6, marginTop: 4 }}><StatusBadge status={user?.memberStatus ?? 'CLEAN'} /></View>
      </Card>

      <SectionTitle>Recent transactions</SectionTitle>
      {transactions.isLoading && <Loading />}
      {transactions.isError && <Text style={s.muted}>{errMsg(transactions.error)}</Text>}
      {transactions.data?.length === 0 && <Text style={s.muted}>No transactions recorded yet.</Text>}
      {transactions.data?.slice(0, 5).map((entry) => (
        <Card key={entry.id} style={{ paddingVertical: 10 }}>
          <View style={s.row}>
            <View style={{ flex: 1, gap: 3 }}>
              <Text style={s.h3}>{transactionTypes[entry.type] ?? entry.type}</Text>
              <Text style={s.muted}>{transactionPurposes[entry.purposeType] ?? entry.purposeType} · {transactionDate(entry.createdAt)}</Text>
            </View>
            <View style={{ alignItems: 'flex-end', gap: 3 }}>
              <Text style={{ fontFamily: fonts.mono, fontSize: 17, color: colors.cocoa }}>
                {amountsVisible ? money(entry.amount) : '••••'}
              </Text>
              <Text style={s.muted}>{entry.status}</Text>
            </View>
          </View>
        </Card>
      ))}

      {firstDue && (
        <Pressable onPress={() => router.push(`/ajo/${firstDue.poolId}`)}>
          <Card style={{ backgroundColor: firstDue.kind === 'MISSED' ? '#FDE4E1' : colors.accentLight }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Ionicons name={noticeIcon(firstDue.kind)} size={20} color={firstDue.kind === 'MISSED' ? colors.red : colors.primary} />
              <Text style={s.h3}>{noticeText(firstDue).title}</Text>
            </View>
            <Text style={s.body}>{noticeText(firstDue).body}</Text>
          </Card>
        </Pressable>
      )}

      {joinRequests.isError && <Text style={s.muted}>Group invitations could not be loaded: {errMsg(joinRequests.error)}</Text>}
      {!!joinRequests.data?.length && (
        <>
          <SectionTitle>Group invitations ({joinRequests.data.length})</SectionTitle>
          {joinRequests.data.map((request) => <GroupJoinRequestCard key={request.id} request={request} />)}
        </>
      )}

      {profile.data && !profile.data.user.hasPin && (
        <Pressable onPress={() => router.push('/settings')}>
          <Card style={{ backgroundColor: colors.accentLight, borderColor: colors.accent }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Ionicons name="lock-closed-outline" size={20} color={colors.primary} />
              <Text style={[s.body, { fontFamily: fonts.bodyBold }]}>Set a 4-digit PIN</Text>
            </View>
            <Text style={s.muted}>It protects your account and is needed for money actions.</Text>
          </Card>
        </Pressable>
      )}

      <ReadOnlyBanner />
      {needSign && <StatusCard tone="yellow" title={t('ib_pleaseSign')} body={t(`ib_consent_${needSign.type}`)} speakText={t('ib_pleaseSign')} onPress={() => router.push({ pathname: '/consent/[type]', params: { type: needSign.type, ...(needSign.groupId ? { groupId: needSign.groupId } : {}) } })} />}
      <SectionTitle>Quick actions</SectionTitle>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -4 }}>
        {quickActions.map((action) => <QuickAction key={action.label} {...action} />)}
      </View>

      <SectionTitle right={<Ionicons name="people-outline" size={22} color={colors.primary} />}>{t('myGroups')}</SectionTitle>
      {groups.data?.length ? groups.data.map((g) => (
        <Pressable key={g.id} onPress={() => router.push(`/groups/${g.id}`)} onLongPress={() => setActionGroup(g)} delayLongPress={450}>
          <Card><Text style={s.h3}>{g.name}{g.adminId === user?.id ? '  · Collector' : ''}</Text></Card>
        </Pressable>
      )) : <Text style={s.muted}>{t('askCollector')}</Text>}

      <DashboardCarousel />

      <GroupActionSheet group={actionGroup} onClose={() => setActionGroup(null)} />

    </Screen>
  );
}
