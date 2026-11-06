import { useState } from 'react';
import { Linking, Text, View } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../auth/AuthContext';
import { Alert } from '../components/feedback';
import { Button, Card, Loading, Screen, Sheet, StatusBadge, s } from '../components/ui';
import { Field, SectionTitle } from '../components/widgets';
import { api, errMsg, money } from '../api/client';
import { colors } from '../theme';

interface AssistantProfile {
  id: string;
  userId: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  services: string;
  feeNaira: number;
  feeDetails: string | null;
  reviewNote: string | null;
  applicant?: { fullName: string; email: string | null; phoneNumber: string | null };
}
interface DirectoryAssistant {
  id: string;
  userId: string;
  fullName: string;
  services: string;
  feeNaira: number;
  feeDetails: string | null;
}
interface AssistanceRequest {
  id: string;
  assistantProfileId: string;
  requesterId: string;
  message: string;
  status: 'REQUESTED' | 'ACCEPTED' | 'DECLINED' | 'COMPLETED' | 'CANCELLED';
  responseNote: string | null;
  otherPartyName: string | null;
  assistantContact?: { email: string | null; phoneNumber: string | null } | null;
}

export default function FinancialAssistance() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const [services, setServices] = useState('');
  const [fee, setFee] = useState('');
  const [feeDetails, setFeeDetails] = useState('');
  const [rate, setRate] = useState<string | undefined>();
  const [rateDetails, setRateDetails] = useState<string | undefined>();
  const [assistant, setAssistant] = useState<DirectoryAssistant | null>(null);
  const [message, setMessage] = useState('');
  const [responseNote, setResponseNote] = useState('');
  const [busy, setBusy] = useState(false);

  const me = useQuery({ queryKey: ['financial-assistance', 'me'], queryFn: async () => (await api.get<{ profile: AssistantProfile | null }>('/financial-assistance/me')).data.profile });
  const directory = useQuery({ queryKey: ['financial-assistance', 'directory'], queryFn: async () => (await api.get<{ assistants: DirectoryAssistant[] }>('/financial-assistance/directory')).data.assistants });
  const requests = useQuery({ queryKey: ['financial-assistance', 'requests'], queryFn: async () => (await api.get<{ requests: AssistanceRequest[] }>('/financial-assistance/requests')).data.requests });
  const adminQueue = useQuery({
    queryKey: ['financial-assistance', 'admin'],
    enabled: user?.role === 'ADMIN',
    queryFn: async () => (await api.get<{ applications: AssistantProfile[] }>('/financial-assistance/admin/applications')).data.applications,
  });

  const refresh = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ['financial-assistance'] }),
      qc.invalidateQueries({ queryKey: ['profile'] }),
    ]);
  };
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try { await fn(); await refresh(); } catch (error) { Alert.alert('Could not complete request', errMsg(error)); } finally { setBusy(false); }
  };
  const apply = () => run(async () => {
    await api.post('/financial-assistance/application', { services: services.trim(), feeNaira: Number(fee), feeDetails: feeDetails.trim() || undefined });
    Alert.alert('Application submitted', 'An administrator will review your financial assistant application.');
  });
  const saveRates = () => run(async () => {
    await api.patch('/financial-assistance/me/rates', {
      feeNaira: Number(rate ?? profile?.feeNaira),
      feeDetails: rateDetails === undefined ? profile?.feeDetails ?? undefined : rateDetails.trim(),
    });
    Alert.alert('Rates updated', 'Your new rate is shown in the assistant directory.');
  });
  const requestHelp = async () => {
    if (!assistant) return;
    await run(async () => {
      await api.post('/financial-assistance/requests', { assistantProfileId: assistant.id, message: message.trim() });
      setAssistant(null);
      setMessage('');
      Alert.alert('Request sent', 'The assistant will review your request in ÀJỌ.');
    });
  };
  const review = (profile: AssistantProfile, status: 'APPROVED' | 'REJECTED') => run(async () => {
    await api.patch(`/financial-assistance/admin/applications/${profile.id}/review`, { status });
  });
  const updateRequest = (request: AssistanceRequest, status: AssistanceRequest['status']) => run(async () => {
    await api.patch(`/financial-assistance/requests/${request.id}/status`, {
      status,
      ...(request.status === 'REQUESTED' && responseNote.trim() ? { responseNote: responseNote.trim() } : {}),
    });
    setResponseNote('');
  });
  const openContact = async (value: string, type: 'tel' | 'mailto') => {
    try { await Linking.openURL(`${type}:${value}`); }
    catch (error) { Alert.alert('Could not open contact app', errMsg(error)); }
  };

  if (me.isLoading || directory.isLoading || requests.isLoading) return <Loading />;
  if (me.isError || directory.isError || requests.isError) {
    return (
      <Screen>
        <Card style={{ gap: 10 }}>
          <Text style={s.h3}>Could not load financial assistance</Text>
          <Text style={s.muted}>{errMsg(me.error ?? directory.error ?? requests.error)}</Text>
          <Button title="Try again" variant="accent" onPress={async () => {
            await Promise.all([me.refetch(), directory.refetch(), requests.refetch()]);
          }} />
        </Card>
      </Screen>
    );
  }
  const profile = me.data;
  const incoming = requests.data?.filter((request) => request.requesterId !== user?.id) ?? [];
  const outgoing = requests.data?.filter((request) => request.requesterId === user?.id) ?? [];
  const myDirectoryEntry = directory.data?.find((item) => item.userId === user?.id);

  return (
    <Screen keyboardAvoiding>
      <Text style={s.body}>Financial assistants help people use ÀJỌ and complete cooperative tasks. Apply to offer a service, or contact an approved assistant below.</Text>
      <Card style={{ backgroundColor: colors.accentLight, borderColor: colors.accent }}>
        <Text style={s.h3}>About fees and approval</Text>
        <Text style={s.muted}>Your stated fee is shown before someone requests help. Discuss and settle fees directly; ÀJỌ does not collect or guarantee these service fees. Only approved assistants appear in the directory.</Text>
      </Card>

      {profile?.status === 'PENDING' && (
        <Card>
          <View style={s.row}><Text style={s.h3}>Application under review</Text><StatusBadge status="PENDING" /></View>
          <Text style={s.body}>{profile.services}</Text>
          <Text style={s.muted}>Proposed fee: {money(profile.feeNaira)}</Text>
        </Card>
      )}
      {profile?.status === 'REJECTED' && (
        <Card style={{ borderColor: colors.red }}>
          <Text style={s.h3}>Application not approved</Text>
          {profile.reviewNote ? <Text style={s.body}>{profile.reviewNote}</Text> : <Text style={s.muted}>You may update your application and submit it again.</Text>}
        </Card>
      )}

      {profile?.status === 'APPROVED' && (
        <Card style={{ gap: 10 }}>
          <View style={s.row}><Text style={s.h3}>Your approved profile</Text><StatusBadge status="APPROVED" /></View>
          <Text style={s.body}>{profile.services}</Text>
          <Field label="New fee (NGN)" value={rate ?? String(profile.feeNaira)} onChangeText={setRate} keyboardType="decimal-pad" />
          <Field label="Fee details (optional)" value={rateDetails ?? profile.feeDetails ?? ''} onChangeText={setRateDetails} maxLength={500} multiline />
          <Button title="Update my rates" variant="accent" onPress={saveRates} loading={busy} disabled={rate !== undefined && (!Number.isFinite(Number(rate)) || Number(rate) < 0 || Number(rate) > 1_000_000)} />
        </Card>
      )}

      {(!profile || profile.status === 'REJECTED') && (
        <Card style={{ gap: 10 }}>
          <SectionTitle>Become a financial assistant</SectionTitle>
          <Text style={s.muted}>Tell people what kind of help you can provide and the fee you charge for one assistance session.</Text>
          <Field label="Services you can help with" value={services || (profile?.status === 'REJECTED' ? profile.services : '')} onChangeText={setServices} placeholder="Describe the ÀJỌ or cooperative tasks you can help people complete" multiline maxLength={2000} />
          <Field label="Fee per assistance session (NGN)" value={fee || (profile?.status === 'REJECTED' ? String(profile.feeNaira) : '')} onChangeText={setFee} keyboardType="decimal-pad" />
          <Field label="Fee details (optional)" value={feeDetails || (profile?.status === 'REJECTED' ? profile.feeDetails ?? '' : '')} onChangeText={setFeeDetails} maxLength={500} multiline />
          <Button title="Submit for approval" variant="accent" onPress={apply} loading={busy} disabled={services.trim().length < 20 || fee === '' || !Number.isFinite(Number(fee)) || Number(fee) < 0 || Number(fee) > 1_000_000} />
        </Card>
      )}

      {user?.role === 'ADMIN' && (
        <>
          <SectionTitle>Assistant applications to review</SectionTitle>
          {adminQueue.isError && <Text style={{ ...s.muted, color: colors.red }}>{errMsg(adminQueue.error)}</Text>}
          {adminQueue.data?.map((application) => (
            <Card key={application.id} style={{ gap: 8 }}>
              <Text style={s.h3}>{application.applicant?.fullName ?? 'Applicant'}</Text>
              <Text style={s.body}>{application.services}</Text>
              <Text style={s.muted}>Proposed fee: {money(application.feeNaira)}{application.feeDetails ? ` · ${application.feeDetails}` : ''}</Text>
              {application.applicant?.email && <Text style={s.muted}>{application.applicant.email}</Text>}
              <View style={s.row}>
                <Button title="Approve" variant="accent" onPress={() => review(application, 'APPROVED')} loading={busy} />
                <Button title="Reject" variant="danger" onPress={() => review(application, 'REJECTED')} loading={busy} />
              </View>
            </Card>
          ))}
          {adminQueue.data?.length === 0 && <Text style={s.muted}>No applications are waiting for review.</Text>}
        </>
      )}

      <SectionTitle>Approved assistants</SectionTitle>
      {directory.data?.filter((item) => item.userId !== user?.id).map((item) => (
        <Card key={item.id} style={{ gap: 8 }}>
          <Text style={s.h3}>{item.fullName}</Text>
          <Text style={s.body}>{item.services}</Text>
          <Text style={{ ...s.body, fontWeight: '700' }}>Fee: {money(item.feeNaira)} per session</Text>
          {item.feeDetails ? <Text style={s.muted}>{item.feeDetails}</Text> : null}
          <Button title="Request assistance" variant="outline" onPress={() => setAssistant(item)} />
        </Card>
      ))}
      {directory.data?.filter((item) => item.userId !== user?.id).length === 0 && <Text style={s.muted}>No approved assistants are listed yet.</Text>}

      {profile?.status === 'APPROVED' && (
        <>
          <SectionTitle>Requests for your assistance</SectionTitle>
          <Text style={s.muted}>Add a short reply when accepting so the member knows what to do next.</Text>
          {incoming.map((request) => (
            <Card key={request.id} style={{ gap: 8 }}>
              <View style={s.row}><Text style={s.h3}>{request.otherPartyName ?? 'ÀJỌ member'}</Text><StatusBadge status={request.status} /></View>
              <Text style={s.body}>{request.message}</Text>
              {request.responseNote ? <Text style={s.muted}>Your note: {request.responseNote}</Text> : null}
              {request.status === 'REQUESTED' && (
                <>
                  <Field label="Reply (optional)" value={responseNote} onChangeText={setResponseNote} maxLength={500} multiline />
                  <View style={s.row}>
                    <Button title="Accept" variant="accent" onPress={() => updateRequest(request, 'ACCEPTED')} loading={busy} />
                    <Button title="Decline" variant="outline" onPress={() => updateRequest(request, 'DECLINED')} loading={busy} />
                  </View>
                </>
              )}
              {request.status === 'ACCEPTED' && <Button title="Mark assistance complete" onPress={() => updateRequest(request, 'COMPLETED')} loading={busy} />}
            </Card>
          ))}
          {incoming.length === 0 && <Text style={s.muted}>No one has requested your assistance yet.</Text>}
        </>
      )}

      <SectionTitle>Your assistance requests</SectionTitle>
      {outgoing.map((request) => (
        <Card key={request.id} style={{ gap: 8 }}>
          <View style={s.row}><Text style={s.h3}>{request.otherPartyName ?? 'Financial assistant'}</Text><StatusBadge status={request.status} /></View>
          <Text style={s.body}>{request.message}</Text>
          {request.responseNote ? <Text style={s.muted}>Assistant note: {request.responseNote}</Text> : null}
          {request.assistantContact && (
            <View style={s.row}>
              {request.assistantContact.phoneNumber ? <Button title="Call assistant" variant="outline" onPress={() => openContact(request.assistantContact!.phoneNumber!, 'tel')} /> : null}
              {request.assistantContact.email ? <Button title="Email assistant" variant="outline" onPress={() => openContact(request.assistantContact!.email!, 'mailto')} /> : null}
            </View>
          )}
          {request.status === 'REQUESTED' && <Button title="Cancel request" variant="outline" onPress={() => updateRequest(request, 'CANCELLED')} loading={busy} />}
        </Card>
      ))}
      {outgoing.length === 0 && <Text style={s.muted}>You have not requested help yet.</Text>}

      {myDirectoryEntry && (
        <Card style={{ borderColor: colors.green }}>
          <Text style={s.h3}>Your profile is visible in the directory</Text>
          <Text style={s.muted}>Members can see your service description and current fee.</Text>
        </Card>
      )}

      <Sheet title={assistant ? `Request ${assistant.fullName}` : 'Request assistance'} visible={!!assistant} onClose={() => setAssistant(null)}>
        {assistant && (
          <View style={{ gap: 10 }}>
            <Text style={s.body}>Fee: {money(assistant.feeNaira)} per session. Explain what you need help with.</Text>
            <Field label="Your request" value={message} onChangeText={setMessage} multiline maxLength={1000} />
            <Button title="Send request" variant="accent" onPress={requestHelp} loading={busy} disabled={message.trim().length < 10} />
            <Text style={s.muted}>Your request is sent privately in ÀJỌ. If the assistant accepts, their email and phone (if available) will be shared with you to arrange help. Fees are settled directly, not through ÀJỌ.</Text>
          </View>
        )}
      </Sheet>
    </Screen>
  );
}
