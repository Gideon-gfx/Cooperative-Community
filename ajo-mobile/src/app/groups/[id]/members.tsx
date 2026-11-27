import { useEffect, useState } from 'react';
import { Text, TextInput, View } from 'react-native';
import { Alert } from '../../../components/feedback';
import { useLocalSearchParams } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, errMsg } from '../../../api/client';
import { Button, Card, Loading, Screen, STATUS_EMOJI, StatusBadge, s } from '../../../components/ui';
import { Field, SectionTitle, TrustBadge, type Trust } from '../../../components/widgets';

interface Row { id: string; fullName: string; phoneNumber?: string; memberStatus: string; accountType: 'SELF' | 'ASSISTED'; role?: string; isAdmin?: boolean; activated?: boolean; trust: Trust }
interface MemberLookup { member: { id: string; fullName: string } | null; alreadyMember: boolean; requestStatus: 'PENDING' | 'ACCEPTED' | 'DECLINED' | null; reason?: 'INVALID_PHONE' | 'NOT_REGISTERED' }
const DIAL_CODES: Record<string, string> = { NG: '+234', GH: '+233', KE: '+254' };

export default function Members() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const qc = useQueryClient();
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [lookup, setLookup] = useState<MemberLookup | null>(null);
  const [lookupState, setLookupState] = useState<'idle' | 'loading' | 'ready' | 'invalid' | 'notRegistered' | 'error'>('idle');
  const [lookupError, setLookupError] = useState('');
  const [busy, setBusy] = useState(false);

  const group = useQuery({ queryKey: ['group-detail', id], queryFn: async () => (await api.get<{ group: { country: string }; members: Row[]; isCollector: boolean; collector: { verified: boolean; groups: number; completedPayouts: number; confirmedPayouts: number } }>(`/groups/${id}`)).data });
  const agent = useQuery({
    queryKey: ['agent-members', id], enabled: !!group.data?.isCollector,
    queryFn: async () => (await api.get<{ members: Row[] }>(`/agent/members?groupId=${id}`)).data.members,
  });

  useEffect(() => {
    let active = true;
    const digits = phone.replace(/\D/g, '');
    if (!id || !group.data?.isCollector || digits.length < 7) {
      return () => { active = false; };
    }
    const timer = setTimeout(async () => {
      try {
        const { data } = await api.get<MemberLookup>(`/groups/${id}/member-lookup`, { params: { phoneNumber: phone } });
        if (!active) return;
        setLookup(data);
        setName(data.member?.fullName ?? '');
        setLookupState(data.reason === 'INVALID_PHONE' ? 'invalid' : data.reason === 'NOT_REGISTERED' ? 'notRegistered' : 'ready');
      } catch (error) {
        if (!active) return;
        setLookup(null);
        setName('');
        setLookupError(errMsg(error));
        setLookupState('error');
      }
    }, 350);
    return () => { active = false; clearTimeout(timer); };
  }, [group.data?.isCollector, id, phone]);

  if (group.isLoading) return <Loading />;
  if (group.isError || !group.data) {
    return <Screen loaderButtons><Text style={s.body}>{errMsg(group.error)}</Text><Button title="Try again" variant="outline" onPress={() => group.refetch()} /></Screen>;
  }
  const rows = group.data.members.map((member) => ({ ...member, ...agent.data?.find((detail) => detail.id === member.id) }));
  const dialCode = DIAL_CODES[group.data.group.country] ?? '+234';

  const add = async () => {
    setBusy(true);
    try {
      const { data } = await api.post<{ fullName: string; alreadyPending: boolean }>(`/groups/${id}/member-requests`, { phoneNumber: phone });
      Alert.alert(data.alreadyPending ? 'Request already sent' : 'Request sent', `${data.fullName} must accept the request before joining the group.`);
      setName(''); setPhone('');
      setLookup(null); setLookupState('idle');
      qc.invalidateQueries({ queryKey: ['agent-members', id] });
      qc.invalidateQueries({ queryKey: ['group-detail', id] });
      qc.invalidateQueries({ queryKey: ['ajo-pool-members', id] });
    } catch (e) { Alert.alert('Error', errMsg(e)); } finally { setBusy(false); }
  };

  return (
    <Screen loaderButtons>
      {group.data.isCollector && (
        <Card style={{ gap: 10 }}>
          <Text style={s.h3}>Add a member</Text>
          <Text style={s.muted}>Enter the number on their ÀJỌ account. They must accept your request before they join this group.</Text>
          <View style={{ gap: 4 }}>
            <Text style={[s.body, { fontWeight: '600' }]}>Phone number</Text>
            <View style={[s.input, { width: '100%', minHeight: 56, borderWidth: 1.5, flexDirection: 'row', alignItems: 'center', gap: 10 }]}>
              <Text style={[s.body, { fontWeight: '700' }]}>{dialCode}</Text>
              <TextInput
                style={[s.body, { flex: 1, minWidth: 0, minHeight: 52, paddingVertical: 0 }]}
                value={phone}
                onChangeText={(value) => {
                  const digits = value.replace(/\D/g, '');
                  const code = dialCode.slice(1);
                  const localNumber = digits.startsWith(code) ? digits.slice(code.length) : digits;
                  setPhone(localNumber);
                  setLookup(null); setName(''); setLookupError('');
                  setLookupState(localNumber.length >= 7 ? 'loading' : 'idle');
                }}
                keyboardType="phone-pad"
                placeholder="803 123 4567"
                accessibilityLabel="Member phone number"
              />
            </View>
          </View>
          <Field label="Full registered name" value={name} onChangeText={setName} editable={false} placeholder={lookupState === 'loading' ? 'Looking up account…' : 'Filled from their account'} />
          {lookupState === 'invalid' && <Text style={{ color: '#B42318' }}>Enter a valid phone number for this group.</Text>}
          {lookupState === 'notRegistered' && <Text style={{ color: '#B42318' }}>No account found. They need to register before you can request to add them.</Text>}
          {lookupState === 'error' && <Text style={{ color: '#B42318' }}>{lookupError}</Text>}
          {lookup?.alreadyMember && <Text style={s.muted}>This person is already a member of the group.</Text>}
          {lookup?.requestStatus === 'PENDING' && <Text style={s.muted}>A request has already been sent to this member.</Text>}
          <Button title="Send join request" onPress={add} loading={busy} disabled={!lookup?.member || lookup.alreadyMember || lookup.requestStatus === 'PENDING' || lookupState !== 'ready'} />
        </Card>
      )}

      <SectionTitle>Members ({rows.length})</SectionTitle>
      {rows.map((m) => (
        <Card key={m.id}>
          <View style={s.row}>
            <View style={{ flex: 1, gap: 3 }}>
              <Text style={s.h3}>{STATUS_EMOJI[m.memberStatus]} {m.fullName}</Text>
              <Text style={s.muted}>{m.isAdmin ? 'Group admin' : m.role === 'COLLECTOR' ? 'Collector' : m.role === 'ADMIN' ? 'Platform admin' : 'Member'}</Text>
            </View>
            <StatusBadge status={m.memberStatus} />
          </View>
          <TrustBadge trust={m.trust} />
          {m.accountType === 'ASSISTED' && <Text style={s.muted}>📞 Account created by collector{m.activated === false ? ' · not yet activated' : ''}</Text>}
          {group.data.isCollector && m.accountType === 'ASSISTED' && (
            <Button title="Send a new temporary PIN" variant="outline" onPress={async () => {
              try { await api.post(`/agent/members/${m.id}/reset-pin`); Alert.alert('Sent', 'A new temporary PIN was sent by SMS.'); } catch (e) { Alert.alert('Error', errMsg(e)); }
            }} />
          )}
        </Card>
      ))}
      {agent.isError && <Text style={s.muted}>Some account details could not load: {errMsg(agent.error)}</Text>}
    </Screen>
  );
}
