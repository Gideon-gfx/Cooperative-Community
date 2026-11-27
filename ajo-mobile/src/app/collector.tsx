import { useMemo, useState } from 'react';
import { Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Alert } from '../components/feedback';
import { useRouter } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, errMsg } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { Button, Card, Screen, StatusBadge, s } from '../components/ui';
import { Chips, Field, SectionTitle, TrustBadge, type Trust } from '../components/widgets';
import { GroupActionSheet } from '../components/GroupActions';
import { LinearGradient } from 'expo-linear-gradient';
import { colors, fonts, gradients } from '../theme';

interface GroupRow { id: string; name: string; adminId: string; currency: string }
interface Member { id: string; fullName: string; memberStatus: string; accountType: string; trust: Trust }

const dateKey = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const dateFromKey = (value: string) => {
  const [year, month, day] = value.split('-').map(Number);
  return new Date(year, month - 1, day);
};
const utcDateFromKey = (value: string) => {
  const [year, month, day] = value.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day, 9));
};
const utcDateKey = (date: Date) => `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`;
const formatDateKey = (value: string) => value
  ? dateFromKey(value).toLocaleDateString('en-NG', { day: 'numeric', month: 'short', year: 'numeric' })
  : '';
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

function CalendarDateRangeField({ label, start, end, expectedEnd, onStartChange, onEndChange }: {
  label: string; start: string; end: string; expectedEnd: string; onStartChange: (value: string) => void; onEndChange: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<'start' | 'end'>('start');
  const [visibleMonth, setVisibleMonth] = useState(() => {
    const date = dateFromKey(start);
    return new Date(date.getFullYear(), date.getMonth(), 1);
  });
  const year = visibleMonth.getFullYear();
  const month = visibleMonth.getMonth();
  const today = dateKey(new Date());
  const previousMonthDisabled = year < new Date().getFullYear() || (year === new Date().getFullYear() && month <= new Date().getMonth());
  const firstDay = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const days = Array.from({ length: Math.ceil((firstDay + daysInMonth) / 7) * 7 }, (_, index) => index - firstDay + 1);

  return (
    <View style={{ gap: 5 }}>
      <Text style={[s.body, { fontWeight: '600' }]}>{label}</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Choose pool start and end dates"
        onPress={() => {
          const date = dateFromKey(start);
          setVisibleMonth(new Date(date.getFullYear(), date.getMonth(), 1));
          setStep('start');
          setOpen((current) => !current);
        }}
        style={{ minHeight: 58, borderWidth: 1, borderColor: colors.border, borderRadius: 12, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: colors.white }}
      >
        <View style={{ flex: 1 }}>
          <Text style={s.muted}>Start</Text>
          <Text style={[s.body, { fontWeight: '700' }]}>{formatDateKey(start)}</Text>
        </View>
        <Text style={[s.body, { color: colors.muted, paddingHorizontal: 8 }]}>→</Text>
        <View style={{ flex: 1 }}>
          <Text style={s.muted}>End</Text>
          <Text style={[s.body, { fontWeight: '700', color: end ? colors.text : colors.muted }]}>{formatDateKey(end) || 'Choose end date'}</Text>
        </View>
        <Ionicons name="calendar-outline" size={20} color={colors.primary} />
      </Pressable>
      {open && (
        <View style={{ padding: 10, gap: 8, borderRadius: 14, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card }}>
          <Text style={[s.body, { fontWeight: '700' }]}>
            {step === 'start' ? 'Choose the start date' : expectedEnd ? `Choose the end date: ${formatDateKey(expectedEnd)}` : 'Select at least two members to choose the end date.'}
          </Text>
          {step === 'end' && expectedEnd && (
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                const date = dateFromKey(expectedEnd);
                setVisibleMonth(new Date(date.getFullYear(), date.getMonth(), 1));
              }}
              style={{ alignSelf: 'flex-start', paddingVertical: 4 }}
            >
              <Text style={{ color: colors.primary, fontWeight: '700' }}>Go to end date</Text>
            </Pressable>
          )}
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Pressable accessibilityRole="button" accessibilityLabel="Previous month" disabled={previousMonthDisabled} onPress={() => setVisibleMonth(new Date(year, month - 1, 1))} style={{ paddingHorizontal: 12, paddingVertical: 6, opacity: previousMonthDisabled ? 0.35 : 1 }}>
              <Text style={[s.h3, { color: colors.primary }]}>‹</Text>
            </Pressable>
            <Text style={[s.body, { fontWeight: '700' }]}>{visibleMonth.toLocaleDateString('en-NG', { month: 'long', year: 'numeric' })}</Text>
            <Pressable accessibilityRole="button" accessibilityLabel="Next month" onPress={() => setVisibleMonth(new Date(year, month + 1, 1))} style={{ paddingHorizontal: 12, paddingVertical: 6 }}>
              <Text style={[s.h3, { color: colors.primary }]}>›</Text>
            </Pressable>
          </View>
          <View style={{ flexDirection: 'row' }}>
            {['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map((day) => (
              <Text key={day} style={{ width: '14.2857%', textAlign: 'center', color: colors.muted, fontWeight: '700' }}>{day}</Text>
            ))}
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
            {days.map((day, index) => {
              if (day < 1 || day > daysInMonth) return <View key={`empty-${index}`} style={{ width: '14.2857%', height: 40 }} />;
              const date = new Date(year, month, day);
              const key = dateKey(date);
              const isEndStep = step === 'end';
              const isSelectable = isEndStep
                ? expectedEnd !== '' && expectedEnd >= today && key === expectedEnd
                : key >= today;
              const inRange = end !== '' && key >= start && key <= end;
              const isRangeBoundary = key === start || key === end || (isEndStep && key === expectedEnd);
              return (
                <Pressable
                  key={key}
                  accessibilityRole="button"
                  accessibilityLabel={date.toLocaleDateString('en-NG', { dateStyle: 'full' })}
                  accessibilityState={{ disabled: !isSelectable, selected: isRangeBoundary }}
                  disabled={!isSelectable}
                  onPress={() => {
                    if (step === 'start') {
                      onStartChange(key);
                      onEndChange('');
                      setStep('end');
                    } else {
                      onEndChange(key);
                      setOpen(false);
                    }
                  }}
                  style={{ width: '14.2857%', height: 40, alignItems: 'center', justifyContent: 'center', opacity: isSelectable ? 1 : 0.35 }}
                >
                  <Text style={{ width: 34, height: 34, textAlign: 'center', textAlignVertical: 'center', borderRadius: 17, overflow: 'hidden', backgroundColor: isRangeBoundary ? colors.primary : inRange ? colors.primaryLight : 'transparent', color: isRangeBoundary ? colors.white : colors.text, fontWeight: isRangeBoundary ? '700' : '500', lineHeight: 34 }}>{day}</Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      )}
    </View>
  );
}

function estimatePoolEnd(start: string, frequency: 'DAILY' | 'WEEKLY' | 'MONTHLY', members: number): string {
  if (!start || members < 2) return '';
  const date = utcDateFromKey(start);
  if (Number.isNaN(date.getTime())) return '';
  if (frequency === 'DAILY') date.setUTCDate(date.getUTCDate() + members);
  else if (frequency === 'WEEKLY') date.setUTCDate(date.getUTCDate() + 7 * members);
  else date.setUTCMonth(date.getUTCMonth() + members);
  return utcDateKey(date);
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
  const [busy, setBusy] = useState(false);

  const members = useQuery({
    queryKey: ['ajo-pool-members', groupId], enabled: !!groupId,
    queryFn: async () => (await api.get<{ members: Member[] }>(`/groups/${groupId}`)).data.members,
  });
  const selectedGroup = groups.find((group) => group.id === groupId);
  const clean = useMemo(() => (members.data ?? []).filter((m) => picked.includes(m.id) && m.memberStatus === 'CLEAN'), [members.data, picked]);
  const estimatedEnd = useMemo(() => estimatePoolEnd(start, freq, picked.length), [start, freq, picked.length]);

  const toggle = (id: string) => {
    setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
    setEnd('');
  };

  const submit = async () => {
    const startDate = utcDateFromKey(start);
    if (start < dateKey(new Date())) return Alert.alert('Start date cannot be before today.');
    if (isNaN(startDate.getTime())) return Alert.alert('Start date must look like 2026-11-01');
    if (!end || end !== estimatedEnd) return Alert.alert('Choose the end date that matches the selected members and frequency.');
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
      <Chips value={groupId} onChange={(v) => { setGroupId(v); setPicked([]); setEnd(''); }} options={groups.map((g) => ({ value: g.id, label: `${g.name} · ${g.currency}` }))} />
      <Field label="Pool name" value={title} onChangeText={setTitle} placeholder="e.g. Weekly Àjọ" />
      <CurrencyAmountField label="Amount each member pays per round" currency={selectedGroup?.currency ?? 'NGN'} value={amount} onChangeText={setAmount} />
      <Chips value={freq} onChange={(value) => { setFreq(value); setEnd(''); }} options={[{ value: 'DAILY', label: 'Daily' }, { value: 'WEEKLY', label: 'Weekly' }, { value: 'MONTHLY', label: 'Monthly' }]} />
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
      <CalendarDateRangeField
        label="Pool date range"
        start={start}
        end={end}
        expectedEnd={estimatedEnd}
        onStartChange={setStart}
        onEndChange={setEnd}
      />
      <Button title="Create pool" loading={busy} disabled={!title.trim() || !(Number(amount) > 0) || picked.length < 2 || start < dateKey(new Date()) || !end || end !== estimatedEnd} onPress={submit} />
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
