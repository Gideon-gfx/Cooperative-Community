import { useState } from 'react';
import { Platform, Pressable, ScrollView, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { Alert } from './feedback';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { format } from 'date-fns';
import { API_URL, api, errMsg, getToken, money } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { colors } from '../theme';
import { Button, Loading, Screen, Sheet, s } from './ui';
import { Chips, Field, usePinPrompt, usePinRequiredHandler } from './widgets';

interface Entry {
  id: string; direction: 'IN' | 'OUT'; type: string; amount: number; note?: string; createdAt: string; refId?: string;
  account?: string; voucherType?: string; referenceNumber?: string; postingDate?: string;
  balance?: number;
}
interface Ledger {
  currency: string; isCollector: boolean; entries: Entry[]; totalIn: number; totalOut: number; heldByCollector: number; stillExpected?: number;
  memberNames?: string[];
  lastAttestation?: { declaredAmount: number; ledgerAmountAtTime: number; mismatch: number; stale: boolean; createdAt: string; note?: string } | null;
}

const TYPE_LABEL: Record<string, string> = {
  CONTRIBUTION: 'Member payment', PAYOUT: 'Payout to recipient', COLLECTOR_FEE: 'Collector fee', FINE_COLLECTED: 'Late fee collected', EXPENSE: 'Expense',
  ADJUSTMENT: 'Adjustment', FOOD_PAYMENT: 'Member payment', REFUND: 'Refund', SUPPLIER_PAYMENT: 'Paid supplier', DRIVER_PAYMENT: 'Paid driver',
};

/** The public book of a pool: every naira in and out, who holds it now, and the collector's own balance statements. */
export function LedgerView({ kind, id }: { kind: 'ajo' | 'food' | 'campaign'; id: string }) {
  const { t } = useAuth();
  const { height: windowHeight } = useWindowDimensions();
  const qc = useQueryClient();
  const base = kind === 'ajo' ? `/ajo/pools/${id}` : kind === 'food' ? `/ccgb/pools/${id}` : `/campaigns/${id}`;
  const who = kind === 'campaign' ? 'host' : 'collector';
  const { data, isLoading } = useQuery({ queryKey: ['ledger', kind, id], queryFn: async () => (await api.get<Ledger>(`${base}/ledger`)).data });
  const { ask, element } = usePinPrompt();
  const pinRequired = usePinRequiredHandler();
  const [sheet, setSheet] = useState<'attest' | 'note' | null>(null);
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [memberSearch, setMemberSearch] = useState('');
  const [memberFilter, setMemberFilter] = useState('__all__');
  const [exporting, setExporting] = useState(false);
  const [type, setType] = useState<'FINE_COLLECTED' | 'EXPENSE' | 'ADJUSTMENT' | 'REFUND'>(kind === 'campaign' ? 'EXPENSE' : 'FINE_COLLECTED');
  const [dir, setDir] = useState<'IN' | 'OUT'>(kind === 'campaign' ? 'OUT' : 'IN');

  if (isLoading || !data) return <Loading />;
  const cur = data.currency;
  const att = data.lastAttestation;
  const accountFor = (entry: Entry) => entry.account ?? entry.note?.split(' · ')[0] ?? '—';
  const isMemberPayment = (entry: Entry) => entry.type === 'CONTRIBUTION' || entry.type === 'FOOD_PAYMENT';
  const members = data.memberNames ?? [...new Set(data.entries.filter(isMemberPayment).map(accountFor).filter((name) => name !== '—'))].sort((a, b) => a.localeCompare(b));
  const listedNet = data.entries.reduce((sum, entry) => sum + (entry.direction === 'IN' ? entry.amount : -entry.amount), 0);
  const orderedEntries = withRunningBalances(
    [...data.entries].sort((a, b) => new Date(a.postingDate ?? a.createdAt).getTime() - new Date(b.postingDate ?? b.createdAt).getTime()),
    data.heldByCollector - listedNet,
  );
  const search = memberSearch.trim().toLocaleLowerCase();
  const filteredEntries = orderedEntries.filter((entry) => {
    const account = accountFor(entry);
    const matchesMember = memberFilter === '__all__' || account === memberFilter;
    const matchesSearch = !search || [account, entry.referenceNumber, entry.note, entry.voucherType, entry.type]
      .some((value) => value?.toLocaleLowerCase().includes(search));
    return matchesMember && matchesSearch;
  });
  let visibleBalance = 0;
  let visibleIn = 0;
  let visibleOut = 0;
  for (const entry of filteredEntries) {
    if (entry.direction === 'IN') { visibleIn += entry.amount; visibleBalance += entry.amount; }
    else { visibleOut += entry.amount; visibleBalance -= entry.amount; }
  }

  const submit = async () => {
    const pin = await ask();
    if (!pin) return;
    try {
      if (sheet === 'attest') await api.post(`${base}/attest`, { declaredAmount: Number(amount), note: note.trim() || undefined, pin });
      else await api.post(`${base}/ledger`, { type, direction: dir, amount: Number(amount), note: note.trim(), pin });
      setSheet(null); setAmount(''); setNote('');
      qc.invalidateQueries({ queryKey: ['ledger', kind, id] });
      qc.invalidateQueries({ queryKey: [kind, id] });
    } catch (e) { if (!pinRequired(e)) Alert.alert('Error', errMsg(e)); }
  };

  const exportSpreadsheet = async () => {
    setExporting(true);
    try {
      const fileName = `ajo-ledger-${id}.xlsx`;
      if (Platform.OS === 'web') {
        const { data: file } = await api.get<Blob>(`/ajo/pools/${id}/export.xlsx`, { responseType: 'blob' });
        const url = URL.createObjectURL(file);
        const link = document.createElement('a');
        link.href = url;
        link.download = fileName;
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      } else {
        if (!FileSystem.cacheDirectory) throw new Error('A local download folder is not available on this device.');
        const token = getToken();
        const download = await FileSystem.downloadAsync(
          `${API_URL}/ajo/pools/${id}/export.xlsx`,
          `${FileSystem.cacheDirectory}${fileName}`,
          { headers: token ? { Authorization: `Bearer ${token}` } : {} },
        );
        if (download.status < 200 || download.status >= 300) throw new Error(`The server could not create the spreadsheet (${download.status}).`);
        if (!(await Sharing.isAvailableAsync())) throw new Error('File sharing is not available on this device.');
        await Sharing.shareAsync(download.uri, {
          dialogTitle: 'ÀJỌ ledger spreadsheet',
          mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          UTI: 'com.microsoft.excel.xlsx',
        });
      }
    } catch (e) { Alert.alert('Error', errMsg(e)); }
    finally { setExporting(false); }
  };

  return (
    <Screen padded={false} fullWidth>
      <View style={{ minHeight: windowHeight, backgroundColor: colors.white }}>
        <View style={{ padding: 10, gap: 8, backgroundColor: '#F3F4F6', borderBottomWidth: 1, borderColor: '#AEB7C2' }}>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
            <Text style={[s.h3, { fontSize: 18 }]}>Pool ledger</Text>
            <Text style={{ color: colors.text, fontSize: 13 }}>
              {kind === 'campaign' ? 'Host holds' : 'Collector holds'}: {money(data.heldByCollector, cur)}
              {'  ·  In: '}{money(data.totalIn, cur)}  ·  Out: {money(data.totalOut, cur)}
              {data.stillExpected !== undefined ? `  ·  Expected: ${money(data.stillExpected, cur)}` : ''}
            </Text>
          </View>
          <TextInput
            style={[s.input, { minHeight: 40, backgroundColor: colors.white }]}
            value={memberSearch}
            onChangeText={setMemberSearch}
            placeholder="Search member, reference, or entry"
            autoCapitalize="none"
            accessibilityLabel="Search ledger entries"
          />
          {members.length > 0 && (
            <View style={{ gap: 4 }}>
              <Text style={{ color: colors.muted, fontSize: 12, fontWeight: '700' }}>Filter by member</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator contentContainerStyle={{ gap: 6 }}>
                {[['__all__', 'All members'] as const, ...members.map((name) => [name, name] as const)].map(([value, label]) => {
                  const selected = memberFilter === value;
                  return (
                    <Pressable
                      key={value}
                      onPress={() => setMemberFilter(value)}
                      accessibilityRole="button"
                      accessibilityState={{ selected }}
                      style={{ minHeight: 34, justifyContent: 'center', paddingHorizontal: 10, borderWidth: 1, borderColor: selected ? colors.primary : '#CDD3DA', backgroundColor: selected ? colors.primaryLight : colors.white }}
                    >
                      <Text style={{ fontSize: 12, fontWeight: '700', color: selected ? colors.primary : colors.text }}>{label}</Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            </View>
          )}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            {kind === 'ajo' && (
              <Pressable onPress={exportSpreadsheet} disabled={exporting} accessibilityRole="button" style={toolbarAction}>
                <Ionicons name="download-outline" size={17} color={colors.text} />
                <Text style={toolbarActionText}>{exporting ? 'Preparing…' : 'Download spreadsheet (.xlsx)'}</Text>
              </Pressable>
            )}
            {data.isCollector && kind !== 'food' && (
              <Pressable onPress={() => setSheet('note')} accessibilityRole="button" style={toolbarAction}>
                <Ionicons name="add-circle-outline" size={17} color={colors.text} />
                <Text style={toolbarActionText}>Add a ledger note</Text>
              </Pressable>
            )}
            {data.isCollector && (
              <Pressable onPress={() => setSheet('attest')} accessibilityRole="button" style={toolbarAction}>
                <Ionicons name="wallet-outline" size={17} color={colors.text} />
                <Text style={toolbarActionText}>Declare how much I hold</Text>
              </Pressable>
            )}
          </View>
          {att ? (
            <Text style={{ color: att.mismatch !== 0 ? colors.warning : colors.muted, fontSize: 12 }}>
              Last statement {format(new Date(att.createdAt), 'dd-MM-yyyy HH:mm')}: {money(att.declaredAmount, cur)}
              {att.mismatch !== 0 ? ` · Difference: ${money(Math.abs(att.mismatch), cur)}` : ' · Matches ledger'}
              {att.stale ? ' · Over a week old' : ''}
            </Text>
          ) : <Text style={{ color: colors.muted, fontSize: 12 }}>The {who} has not yet stated how much they hold.</Text>}
          {data.entries.length > 0 && filteredEntries.length === 0 && (
            <Text style={{ color: colors.muted, fontSize: 12 }}>No entries match this search or member filter.</Text>
          )}
        </View>

        <ScrollView horizontal showsHorizontalScrollIndicator>
          <View>
            <View style={{ flexDirection: 'row', backgroundColor: '#E8EDF3', borderBottomWidth: 1, borderColor: '#AEB7C2' }}>
              {[
                ['Posting Date / Time', 172], ['Account', 190], ['Inflow', 135], ['Outflow', 135],
                [`Balance (${cur})`, 150], ['Voucher Type', 145], ['Reference number', 250],
              ].map(([label, width]) => (
                <Text key={String(label)} style={{ width: Number(width), padding: 9, borderRightWidth: 1, borderColor: '#CDD3DA', color: colors.text, fontSize: 13, fontWeight: '800' }}>
                  {label}
                </Text>
              ))}
            </View>
            {filteredEntries.length === 0 ? Array.from({ length: Math.max(8, Math.floor((windowHeight - 240) / 40)) }, (_, index) => (
              <View key={`empty-${index}`} style={{ flexDirection: 'row', backgroundColor: index % 2 ? '#F8FAFC' : colors.white, borderBottomWidth: 1, borderColor: '#D8DDE3' }}>
                {[172, 190, 135, 135, 150, 145, 250].map((width, column) => <Text key={column} style={tableCell(width)}>{' '}</Text>)}
              </View>
            )) : (
              <>
                {filteredEntries.map((entry, index) => {
                  const paymentTime = entry.postingDate ?? entry.createdAt;
                  const isInflow = entry.direction === 'IN';
                  const voucher = entry.voucherType === 'PAYSTACK' ? 'Paystack' : entry.voucherType === 'TRANSFER' ? 'Transfer' : entry.voucherType === 'CASH' ? 'Cash' : entry.voucherType ?? TYPE_LABEL[entry.type] ?? 'Journal Entry';
                  return (
                    <View key={entry.id} style={{ flexDirection: 'row', backgroundColor: index % 2 ? '#F8FAFC' : colors.white, borderBottomWidth: 1, borderColor: '#D8DDE3' }}>
                      <Text style={tableCell(172)}>{format(new Date(paymentTime), 'dd-MM-yyyy HH:mm:ss')}</Text>
                      <Text numberOfLines={1} style={tableCell(190)}>{accountFor(entry)}</Text>
                      <Text style={[tableCell(135), { textAlign: 'right', color: isInflow ? '#166534' : colors.text }]}>{isInflow ? money(entry.amount, cur) : ''}</Text>
                      <Text style={[tableCell(135), { textAlign: 'right', color: isInflow ? colors.text : colors.warning }]}>{isInflow ? '' : money(entry.amount, cur)}</Text>
                      <Text style={[tableCell(150), { textAlign: 'right' }]}>{money(entry.balance ?? 0, cur)}</Text>
                      <Text style={tableCell(145)}>{voucher}</Text>
                      <Text numberOfLines={1} style={tableCell(250)}>{entry.referenceNumber ?? entry.refId ?? ''}</Text>
                    </View>
                  );
                })}
                <View style={{ flexDirection: 'row', backgroundColor: '#EDF1F5', borderBottomWidth: 1, borderColor: '#AEB7C2' }}>
                  <Text style={[tableCell(172), { fontWeight: '800' }]}>Total</Text>
                  <Text style={tableCell(190)} />
                  <Text style={[tableCell(135), { textAlign: 'right', fontWeight: '800' }]}>{money(visibleIn, cur)}</Text>
                  <Text style={[tableCell(135), { textAlign: 'right', fontWeight: '800' }]}>{money(visibleOut, cur)}</Text>
                  <Text style={[tableCell(150), { textAlign: 'right', fontWeight: '800' }]}>{money(visibleBalance, cur)}</Text>
                  <Text style={tableCell(145)} />
                  <Text style={tableCell(250)} />
                </View>
                <View style={{ flexDirection: 'row', backgroundColor: '#E8EDF3' }}>
                  <Text style={[tableCell(172), { fontWeight: '800' }]}>Closing (Opening + Total)</Text>
                  <Text style={tableCell(190)} />
                  <Text style={tableCell(135)} />
                  <Text style={tableCell(135)} />
                  <Text style={[tableCell(150), { textAlign: 'right', fontWeight: '800' }]}>{money(visibleBalance, cur)}</Text>
                  <Text style={tableCell(145)} />
                  <Text style={tableCell(250)} />
                </View>
              </>
            )}
          </View>
        </ScrollView>
      </View>

      <Sheet title={sheet === 'attest' ? 'How much do you hold now?' : 'Ledger note'} visible={!!sheet} onClose={() => setSheet(null)}>
        <View style={{ gap: 10 }}>
          {sheet === 'note' && (
            <>
              <Chips value={type} onChange={(v) => { setType(v); if (v !== 'ADJUSTMENT') setDir(v === 'FINE_COLLECTED' ? 'IN' : 'OUT'); }} options={kind === 'campaign'
                ? [{ value: 'EXPENSE', label: 'Expense out' }, { value: 'REFUND', label: 'Refund out' }, { value: 'ADJUSTMENT', label: 'Adjustment' }]
                : [{ value: 'FINE_COLLECTED', label: 'Late fee in' }, { value: 'EXPENSE', label: 'Expense out' }, { value: 'ADJUSTMENT', label: 'Adjustment' }]} />
              {type === 'ADJUSTMENT' && <Chips value={dir} onChange={setDir} options={[{ value: 'IN', label: 'Money in' }, { value: 'OUT', label: 'Money out' }]} />}
            </>
          )}
          <Field label={t('amount')} value={amount} onChangeText={setAmount} keyboardType="numeric" />
          <Field label={sheet === 'attest' ? 'Note (optional)' : 'What is this for? (members will see it)'} value={note} onChangeText={setNote} />
          <Button title={t('continue')} disabled={!(Number(amount) >= 0) || amount === '' || (sheet === 'note' && note.trim().length < 3) || (sheet === 'note' && Number(amount) <= 0)} onPress={submit} />
        </View>
      </Sheet>
      {element}
    </Screen>
  );
}

const toolbarAction = { minHeight: 38, flexDirection: 'row' as const, alignItems: 'center' as const, gap: 6, paddingHorizontal: 9, borderWidth: 1, borderColor: '#AEB7C2', backgroundColor: '#FFFFFF' };
const toolbarActionText = { color: colors.text, fontSize: 12, fontWeight: '700' as const };

function withRunningBalances(entries: Entry[], openingBalance: number): Entry[] {
  let balance = openingBalance;
  return entries.map((entry) => {
    balance += entry.direction === 'IN' ? entry.amount : -entry.amount;
    return { ...entry, balance };
  });
}

const tableCell = (width: number) => ({
  width,
  minHeight: 40,
  paddingHorizontal: 8,
  paddingVertical: 10,
  borderRightWidth: 1,
  borderColor: '#D8DDE3',
  color: colors.text,
  fontSize: 12,
});
