import { useMemo, useState } from 'react';
import { Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { Alert } from '../components/feedback';
import { useRouter } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, errMsg } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { Button, Card, Screen, StatusBadge, s } from '../components/ui';
import { Chips, Field, SectionTitle, TrustBadge, type Trust } from '../components/widgets';
import { GroupActionSheet } from '../components/GroupActions';
import DateRangePicker from '../components/DateRangePicker';
import { LinearGradient } from 'expo-linear-gradient';
import { colors, fonts, gradients } from '../theme';

interface GroupRow { id: string; name: string; adminId: string; currency: string }
interface Member { id: string; fullName: string; memberStatus: string; accountType: string; trust: Trust }

const dateKey = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const utcDateFromKey = (value: string) => {
  const [year, month, day] = value.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day, 9));
};
const tomorrow = () => {
  const date = new Date();
  date.setDate(date.getDate() + 1);
  return dateKey(date);
};
const formatAmount = (amount: string) => {
  const value = Number(amount);
  return amount && Number.isFinite(value)
    ? value.toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    : amount;
};
const currencyLabel = (currency: string) => {
  const symbols: Record<string, string> = { NGN: '₦', GHS: 'GH₵', KES: 'KSh' };
  return `${currency} (${symbols[currency] ?? currency})`;
};
const cleanAmount = (value: string) => {
  const cleanValue = value.replace(/[^\d.]/g, '');
  const dot = cleanValue.indexOf('.');
  return dot < 0 ? cleanValue : `${cleanValue.slice(0, dot)}.${cleanValue.slice(dot + 1).replace(/\./g, '').slice(0, 2)}`;
};

function CurrencyAmountField({ label, currency, value, onChangeText }: {
  label: string; currency: string; value: string; onChangeText: (value: string) => void;
}) {
  const [focused, setFocused] = useState(false);
  return (
    <Field
      label={`${label} · ${currencyLabel(currency)}`}
      value={focused ? value : formatAmount(value)}
      onChangeText={(text) => onChangeText(cleanAmount(text))}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      keyboardType="numeric"
      placeholder="e.g. 1,000.00"
    />
  );
}

function CreateGroup({ onDone }: { onDone: () => void }) {
  const qc = useQueryClient();
  const [name, setName] = useState('');
  const [country, setCountry] = useState<'NG' | 'GH' | 'KE'>('NG');
  const [busy, setBusy] = useState(false);
  return (
    <View style={{ gap: 10 }}>
      <Field label="Group name" value={name} onChangeText={setName} placeholder="e.g. Ikeja Market Women" />
      <Chips value={country} onChange={setCountry} options={[{ value: 'NG', label: '🇳🇬 NGN' }, { value: 'GH', label: '🇬🇭 GHS' }, { value: 'KE', label: '🇰🇪 KES' }]} />
      <Button title="Create group" loading={busy} disabled={name.trim().length < 2} onPress={async () => {
        setBusy(true);
        try {
          await api.post('/groups/create', { name: name.trim(), country });
          setName('');
          qc.invalidateQueries({ queryKey: ['my-groups'] });
          Alert.alert('Group created');
          onDone();
        } catch (e) { Alert.alert('Error', errMsg(e)); } finally { setBusy(false); }
      }} />
    </View>
  );
}

function CreateAjoPool({ groups, onDone }: { groups: GroupRow[]; onDone: () => void }) {
  const router = useRouter();
  const qc = useQueryClient();
  const [groupId, setGroupId] = useState(groups[0]?.id ?? '');
  const [title, setTitle] = useState('');
  const [amount, setAmount] = useState('');
  const [freq, setFreq] = useState<'DAILY' | 'WEEKLY' | 'MONTHLY'>('WEEKLY');
  const [fee, setFee] = useState('2');
  const [lateFee, setLateFee] = useState('0');
  const [grace, setGrace] = useState('1');
  const [start, setStart] = useState(tomorrow());
  const [end, setEnd] = useState('');
  const [rules, setRules] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const [guarantors, setGuarantors] = useState<Record<string, string>>({});
  const [policyExpanded, setPolicyExpanded] = useState(false);
  const [policyRead, setPolicyRead] = useState(false);
  const [policyAccepted, setPolicyAccepted] = useState(false);
  const [busy, setBusy] = useState(false);

  const members = useQuery({
    queryKey: ['ajo-pool-members', groupId], enabled: !!groupId,
    queryFn: async () => (await api.get<{ members: Member[] }>(`/groups/${groupId}`)).data.members,
  });
  const selectedGroup = groups.find((group) => group.id === groupId);
  const clean = useMemo(() => (members.data ?? []).filter((m) => picked.includes(m.id) && m.memberStatus === 'CLEAN'), [members.data, picked]);
  const toggle = (id: string) => {
    setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  };

  const missingReasons: string[] = [];
  if (title.trim().length < 2) missingReasons.push('Pool name (at least 2 characters)');
  if (!(Number(amount) > 0)) missingReasons.push('Amount per round');
  if (picked.length < 2) missingReasons.push('Select at least 2 members');
  if (!start || start < dateKey(new Date())) missingReasons.push('Valid start date (today or later)');
  if (!end || end < start) missingReasons.push('Valid collection deadline (on or after start date)');
  if (!policyRead || !policyAccepted) missingReasons.push('Read and accept the Àjọ Pool Policy');

  const submit = async () => {
    if (title.trim().length < 2) return Alert.alert('Pool name required', 'Enter a pool name (at least 2 characters).');
    if (!(Number(amount) > 0)) return Alert.alert('Amount required', 'Enter a valid amount each member pays per round.');
    if (picked.length < 2) return Alert.alert('More members needed', 'Select at least 2 members for an Àjọ pool.');
    const startDate = utcDateFromKey(start);
    if (!start || start < dateKey(new Date())) return Alert.alert('Invalid start date', 'Start date cannot be before today.');
    if (isNaN(startDate.getTime())) return Alert.alert('Invalid start date', 'Enter a valid start date.');
    if (!end || end < start) return Alert.alert('Invalid deadline', 'Choose a collection deadline on or after the start date.');
    if (!policyRead || !policyAccepted) return Alert.alert('Policy required', 'Please read and accept the Àjọ Pool Policy before creating the pool.');
    setBusy(true);
    try {
      const { data } = await api.post('/ajo/pools/create', {
        groupId, title: title.trim(), amountPerMember: Number(amount), cycleFrequency: freq, collectorFeePct: Number(fee), memberIds: picked,
        startDate: startDate.toISOString(), endDate: utcDateFromKey(end).toISOString(), rulesText: rules.trim() || undefined, lateFeeAmount: Number(lateFee) || 0, graceDays: Number(grace) || 0,
        guarantors: Object.keys(guarantors).length ? guarantors : undefined,
      });
      qc.invalidateQueries();
      onDone();
      Alert.alert('Pool created', 'Every member has been told by SMS.', [{ text: 'Open', onPress: () => router.push(`/ajo/${data.pool.id}`) }]);
    } catch (e) { Alert.alert('Error', errMsg(e)); } finally { setBusy(false); }
  };

  if (!groups.length) return <Text style={s.muted}>Create a group first.</Text>;
  return (
    <View style={{ gap: 10 }}>
      <Text style={[s.body, { fontWeight: '600' }]}>Group and currency</Text>
      <Chips value={groupId} onChange={(v) => { setGroupId(v); setPicked([]); }} options={groups.map((g) => ({ value: g.id, label: `${g.name} · ${g.currency}` }))} />
      <Field label="Pool name" value={title} onChangeText={setTitle} placeholder="e.g. Weekly Àjọ" />
      <CurrencyAmountField label="Amount each member pays per round" currency={selectedGroup?.currency ?? 'NGN'} value={amount} onChangeText={setAmount} />
      <Chips value={freq} onChange={setFreq} options={[{ value: 'DAILY', label: 'Daily' }, { value: 'WEEKLY', label: 'Weekly' }, { value: 'MONTHLY', label: 'Monthly' }]} />
      <Field label="Your fee (% of each payout)" value={fee} onChangeText={setFee} keyboardType="numeric" />
      <Field label="Late fee (amount, 0 for none)" value={lateFee} onChangeText={setLateFee} keyboardType="numeric" />
      <Field label="Grace days before a member is marked late" value={grace} onChangeText={setGrace} keyboardType="numeric" />
      <Field label="Pool rules (members must accept)" value={rules} onChangeText={setRules} multiline placeholder="e.g. Pay by 5pm on the due date. Late payers pay the late fee." />

      <Text style={[s.body, { fontWeight: '700' }]}>Members ({picked.length} selected)</Text>
      <Text style={s.muted}>Each selected member gets one payout. Payout order is randomized automatically.</Text>
      {members.data?.map((m) => {
        const on = picked.includes(m.id);
        return (
          <View key={m.id} style={{ borderRadius: 12, borderWidth: 2, borderColor: on ? colors.primary : colors.border, padding: 8, gap: 6 }}>
            <Pressable onPress={() => toggle(m.id)} style={[s.row, { minHeight: 40 }]}>
              <Text style={[s.body, { fontWeight: on ? '800' : '500' }]}>{on ? '☑' : '☐'} {m.fullName}{m.accountType === 'ASSISTED' ? ' 📞' : ''}</Text>
              <TrustBadge trust={m.trust} compact />
            </Pressable>
            {on && m.memberStatus === 'DEFAULTER' && (
              <View style={{ gap: 4 }}>
                <Text style={{ color: colors.warning, fontWeight: '700' }}>Flagged defaulter: choose a guarantor</Text>
                <Chips value={guarantors[m.id] ?? ''} onChange={(v) => setGuarantors((g) => ({ ...g, [m.id]: v }))} options={clean.map((c) => ({ value: c.id, label: c.fullName }))} />
              </View>
            )}
          </View>
        );
      })}
      <Text style={s.muted}>Choose the collection deadline separately; it does not change the payout schedule.</Text>
      <DateRangePicker
        start={start}
        end={end}
        onStartChange={(value) => {
          setStart(value);
          if (end && end < value) setEnd('');
        }}
        onEndChange={setEnd}
      />

      {/* ── Pool Policy (must be read & checked before creating) ── */}
      <View style={{ borderRadius: 14, borderWidth: 1.5, borderColor: policyAccepted ? colors.green : colors.border, backgroundColor: colors.card, padding: 12, gap: 10 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <Text style={[s.body, { fontWeight: '700', flex: 1 }]}>📜 Àjọ Pool Policy</Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              setPolicyExpanded((v) => !v);
              setPolicyRead(true);
            }}
            style={{ paddingVertical: 6, paddingHorizontal: 10, borderRadius: 8, backgroundColor: colors.primaryLight }}
          >
            <Text style={{ fontSize: 12, fontFamily: fonts.bodyBold, color: colors.primary }}>
              {policyExpanded ? 'Hide policy' : policyRead ? 'Read again' : 'Read policy'}
            </Text>
          </Pressable>
        </View>

        {policyExpanded && (
          <View style={{ borderRadius: 10, backgroundColor: colors.white, borderWidth: 1, borderColor: colors.border, padding: 10, gap: 6 }}>
            <Text style={{ fontSize: 12, fontFamily: fonts.bodyBold, color: colors.text }}>Collector &amp; Pool Commitments</Text>
            <Text style={{ fontSize: 12, fontFamily: fonts.body, color: colors.muted, lineHeight: 18 }}>
              1. Transparent payout order: Payout order is randomized fairly and cannot be altered after the pool starts.{'\n'}
              2. Timely disbursements: Collected funds must be disbursed to the scheduled recipient within 24 hours of round completion.{'\n'}
              3. Clear fees &amp; penalties: Only the declared collector fee, late fee, and grace period apply—no hidden charges.{'\n'}
              4. Member protection: Flagged defaulters require an approved clean guarantor before joining a pool.{'\n'}
              5. Record keeping: All contributions and payouts are logged on the cooperative ledger and notified via SMS.
            </Text>
          </View>
        )}

        <Pressable
          accessibilityRole="checkbox"
          accessibilityState={{ checked: policyAccepted }}
          onPress={() => {
            if (!policyRead) {
              setPolicyExpanded(true);
              setPolicyRead(true);
              return;
            }
            setPolicyAccepted((v) => !v);
          }}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 36 }}
        >
          <View style={{
            width: 22, height: 22, borderRadius: 6, borderWidth: 2,
            borderColor: policyAccepted ? colors.green : colors.primary,
            backgroundColor: policyAccepted ? colors.green : colors.white,
            alignItems: 'center', justifyContent: 'center',
          }}>
            {policyAccepted && <Text style={{ color: colors.white, fontSize: 13, fontWeight: '800' }}>✓</Text>}
          </View>
          <Text style={[s.body, { flex: 1, fontSize: 13, fontWeight: policyAccepted ? '700' : '500', color: policyRead ? colors.text : colors.muted }]}>
            {policyRead ? 'I have read and agree to the Àjọ Pool Policy' : 'Tap "Read policy" first, then check to agree'}
          </Text>
        </Pressable>
      </View>

      {missingReasons.length > 0 && (
        <Text style={{ fontSize: 12, color: colors.muted, fontFamily: fonts.body }}>
          Required before creating: {missingReasons.join(' · ')}
        </Text>
      )}

      <Button title="Create pool" loading={busy} onPress={submit} />
    </View>
  );
}

function CreateFoodPool({ groups, onDone }: { groups: GroupRow[]; onDone: () => void }) {
  const router = useRouter();
  const qc = useQueryClient();
  const [groupId, setGroupId] = useState(groups[0]?.id ?? '');
  const [amount, setAmount] = useState('');
  const [target, setTarget] = useState('10');
  const [hub, setHub] = useState('');
  const [hours, setHours] = useState('48');
  const [deposit, setDeposit] = useState('50');
  const [busy, setBusy] = useState(false);
  const selectedGroup = groups.find((group) => group.id === groupId);
  if (!groups.length) return null;
  return (
    <View style={{ gap: 10 }}>
      <Text style={[s.body, { fontWeight: '600' }]}>Group and currency</Text>
      <Chips value={groupId} onChange={setGroupId} options={groups.map((g) => ({ value: g.id, label: `${g.name} · ${g.currency}` }))} />
      <CurrencyAmountField label="Price of one share" currency={selectedGroup?.currency ?? 'NGN'} value={amount} onChangeText={setAmount} />
      <Field label="Members needed" value={target} onChangeText={setTarget} keyboardType="numeric" />
      <Field label="Collection point (address)" value={hub} onChangeText={setHub} />
      <Field label="Open for how many hours?" value={hours} onChangeText={setHours} keyboardType="numeric" />
      <Field label="Deposit to supplier before delivery (%)" value={deposit} onChangeText={setDeposit} keyboardType="numeric" />
      <Button title="Open food pool" loading={busy} disabled={!(Number(amount) > 0) || hub.trim().length < 3} onPress={async () => {
        setBusy(true);
        try {
          const { data } = await api.post('/ccgb/pools/create', { groupId, contributionAmt: Number(amount), targetMembers: Number(target), communityHubAddr: hub.trim(), liveWindowHours: Number(hours), supplierDepositPct: Number(deposit) });
          qc.invalidateQueries();
          onDone();
          router.push(`/food/${data.pool.id}`);
        } catch (e) { Alert.alert('Error', errMsg(e)); } finally { setBusy(false); }
      }} />
    </View>
  );
}

const initials = (name: string) => name.split(' ').filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join('');

const TILES = [
  { key: 'group', icon: '👥', title: 'Create a group', sub: 'Gather your members in one place', tint: colors.indigo },
  { key: 'ajo', icon: '💰', title: 'Start an Àjọ pool', sub: 'Rotating savings with a clear order', tint: colors.zobo },
  { key: 'food', icon: '🛒', title: 'Open a food pool', sub: 'Buy in bulk together and share the cost', tint: colors.green },
] as const;

export default function CollectorHub() {
  const { user } = useAuth();
  const router = useRouter();
  const [open, setOpen] = useState<'group' | 'ajo' | 'food' | null>(null);
  const [actionGroup, setActionGroup] = useState<GroupRow | null>(null);
  const groups = useQuery({ queryKey: ['my-groups'], queryFn: async () => (await api.get<{ groups: GroupRow[] }>('/groups/mine')).data.groups });
  const mine = (groups.data ?? []).filter((g) => g.adminId === user?.id);
  const waiting = !user?.collectorApproved && user?.role === 'COLLECTOR';

  const activeTile = TILES.find((t) => t.key === open);

  return (
    <Screen loaderButtons>
      <LinearGradient colors={[...gradients.zobo]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ borderRadius: 20, padding: 20, gap: 6, borderWidth: 1.5, borderColor: colors.cocoa }}>
        <Text style={{ fontFamily: fonts.mono, fontSize: 12, letterSpacing: 1.5, color: colors.gold }}>COLLECTOR</Text>
        <Text style={{ fontFamily: fonts.displayHeavy, fontSize: 24, color: colors.white }}>Collector tools</Text>
        <Text style={{ fontFamily: fonts.body, fontSize: 15, color: colors.cream }}>Run your groups, pools and members from here.</Text>
        <View style={{ flexDirection: 'row', gap: 10, marginTop: 10 }}>
          <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.25)', borderRadius: 14, padding: 12 }}>
            <Text style={{ fontFamily: fonts.mono, fontSize: 26, color: colors.gold }}>{mine.length}</Text>
            <Text style={{ fontFamily: fonts.body, fontSize: 13, color: colors.cream }}>{mine.length === 1 ? 'group' : 'groups'}</Text>
          </View>
          <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.25)', borderRadius: 14, padding: 12 }}>
            <Text style={{ fontFamily: fonts.mono, fontSize: 26, color: colors.gold }}>{waiting ? '⏳' : '✓'}</Text>
            <Text style={{ fontFamily: fonts.body, fontSize: 13, color: colors.cream }}>{waiting ? 'awaiting approval' : 'collector approved'}</Text>
          </View>
        </View>
      </LinearGradient>

      {waiting && (
        <Card style={{ backgroundColor: colors.accentLight, borderColor: colors.accent }}>
          <Text style={[s.body, { fontFamily: fonts.bodyBold }]}>⏳ Waiting for approval</Text>
          <Text style={s.muted}>A platform admin must approve your collector account before you can create groups.</Text>
        </Card>
      )}

      <SectionTitle>Create something new</SectionTitle>
      {TILES.map((t) => (
        <Pressable
          key={t.key}
          accessibilityRole="button"
          onPress={() => setOpen(t.key)}
          style={({ pressed }) => ({
            minHeight: 76,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 14,
            borderRadius: 18,
            borderWidth: 1.5,
            borderColor: colors.cocoa,
            backgroundColor: pressed ? t.tint : colors.card,
            padding: 14,
            shadowColor: colors.cocoa,
            shadowOffset: { width: 3, height: 3 },
            shadowOpacity: 1,
            shadowRadius: 0,
            elevation: 3,
            opacity: pressed ? 0.9 : 1,
          })}
        >
          <View style={{ width: 48, height: 48, borderRadius: 14, backgroundColor: t.tint, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ fontSize: 24 }}>{t.icon}</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={{ fontFamily: fonts.display, fontSize: 16, color: colors.text }}>{t.title}</Text>
            <Text style={{ fontFamily: fonts.body, fontSize: 13, color: colors.muted }}>{t.sub}</Text>
          </View>
          <Text style={{ fontSize: 22, color: colors.muted }}>›</Text>
        </Pressable>
      ))}

      {/* ── Create popup bottom-sheet ──────────────────────────── */}
      <Modal
        visible={open !== null}
        transparent
        animationType="slide"
        onRequestClose={() => setOpen(null)}
      >
        <View style={{ flex: 1, justifyContent: 'flex-end' }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close create form"
            onPress={() => setOpen(null)}
            style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: 'rgba(0,0,0,0.48)' }}
          />

          <View style={{
            width: '100%',
            maxWidth: 720,
            maxHeight: '88%',
            alignSelf: 'center',
            backgroundColor: colors.background,
            borderTopLeftRadius: 28,
            borderTopRightRadius: 28,
            borderWidth: 1,
            borderBottomWidth: 0,
            borderColor: colors.border,
            overflow: 'hidden',
            shadowColor: colors.cocoa,
            shadowOffset: { width: 0, height: -8 },
            shadowOpacity: 0.14,
            shadowRadius: 20,
            elevation: 20,
          }}>
            <View style={{ alignItems: 'center', paddingTop: 12, paddingBottom: 6 }}>
              <View style={{ width: 44, height: 5, borderRadius: 3, backgroundColor: colors.border }} />
            </View>

            <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, paddingBottom: 14, gap: 12 }}>
              {activeTile && (
                <View style={{ width: 44, height: 44, borderRadius: 13, backgroundColor: activeTile.tint, alignItems: 'center', justifyContent: 'center' }}>
                  <Text style={{ fontSize: 22 }}>{activeTile.icon}</Text>
                </View>
              )}
              <Text style={{ fontFamily: fonts.displayHeavy, fontSize: 20, color: colors.text, flex: 1 }}>
                {activeTile?.title ?? ''}
              </Text>
              <Pressable
                onPress={() => setOpen(null)}
                hitSlop={14}
                accessibilityRole="button"
                accessibilityLabel="Close create form"
                style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: colors.card, alignItems: 'center', justifyContent: 'center' }}
              >
                <Text style={{ fontSize: 15, color: colors.muted }}>✕</Text>
              </Pressable>
            </View>

            {activeTile && (
              <View style={{ height: 2, backgroundColor: activeTile.tint, marginHorizontal: 20, borderRadius: 2, marginBottom: 14, opacity: 0.5 }} />
            )}

            <ScrollView
              style={{ paddingHorizontal: 20 }}
              contentContainerStyle={{ paddingBottom: 32, gap: 10 }}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              {open === 'group' && <CreateGroup onDone={() => setOpen(null)} />}
              {open === 'ajo' && <CreateAjoPool groups={mine} onDone={() => setOpen(null)} />}
              {open === 'food' && <CreateFoodPool groups={mine} onDone={() => setOpen(null)} />}
            </ScrollView>
          </View>
        </View>
      </Modal>

      <SectionTitle>My groups</SectionTitle>
      {mine.length === 0 && <Card><Text style={s.muted}>You have not created a group yet. Tap &quot;Create a group&quot; above to start.</Text></Card>}
      {mine.map((g) => (
        <Pressable key={g.id} delayLongPress={450} onLongPress={() => setActionGroup(g)} accessibilityHint="Long press for group actions">
          <Card style={{ gap: 12 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <View style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: colors.orange, borderWidth: 2, borderColor: colors.cocoa, alignItems: 'center', justifyContent: 'center' }}>
                <Text style={{ fontFamily: fonts.display, fontSize: 16, color: colors.cocoa }}>{initials(g.name)}</Text>
              </View>
              <Text style={[s.h3, { flex: 1 }]} numberOfLines={2}>{g.name}</Text>
              <StatusBadge status={g.currency} />
            </View>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Button style={{ flex: 1 }} title="💬 Chat" variant="outline" onPress={() => router.push(`/groups/${g.id}`)} />
              <Button style={{ flex: 2 }} title="👥 Members & accounts" variant="accent" onPress={() => router.push(`/groups/${g.id}/members`)} />
            </View>
          </Card>
        </Pressable>
      ))}
      <GroupActionSheet group={actionGroup} onClose={() => setActionGroup(null)} />
    </Screen>
  );
}
