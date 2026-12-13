import { useState } from 'react';
import { Linking, Platform, Text, View } from 'react-native';
import { useHeaderHeight } from '@react-navigation/elements';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../auth/AuthContext';
import { Alert } from '../components/feedback';
import { Button, Card, Loading, Screen, Sheet, StatusBadge, s } from '../components/ui';
import { Field, SectionTitle } from '../components/widgets';
import { api, errMsg, money } from '../api/client';
import { colors, gradients } from '../theme';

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
  const headerHeight = useHeaderHeight();
  const qc = useQueryClient();
  const [services, setServices] = useState<string | null>(null);
  const [fee, setFee] = useState<string | null>(null);
  const [feeDetails, setFeeDetails] = useState<string | null>(null);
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
  const profile = me.data;
  const applicationServices = services ?? (profile?.status === 'REJECTED' ? profile.services : '');
  const applicationFee = fee ?? (profile?.status === 'REJECTED' ? String(profile.feeNaira) : '');
  const applicationFeeDetails = feeDetails ?? (profile?.status === 'REJECTED' ? profile.feeDetails ?? '' : '');
  const canSubmitApplication = applicationServices.trim().length >= 20
    && applicationFee !== ''
    && Number.isFinite(Number(applicationFee))
    && Number(applicationFee) >= 0
    && Number(applicationFee) <= 1_000_000;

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
    await api.post('/financial-assistance/application', {
      services: applicationServices.trim(),
      feeNaira: Number(applicationFee),
      feeDetails: applicationFeeDetails.trim() || undefined,
    });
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
  const incoming = requests.data?.filter((request) => request.requesterId !== user?.id) ?? [];
  const outgoing = requests.data?.filter((request) => request.requesterId === user?.id) ?? [];
  const myDirectoryEntry = directory.data?.find((item) => item.userId === user?.id);

  return (
    <Screen keyboardAvoiding keyboardBehavior={Platform.OS === 'ios' ? 'padding' : 'height'} keyboardVerticalOffset={headerHeight}>
      <LinearGradient colors={[...gradients.zobo]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ borderRadius: 22, padding: 20, gap: 12 }}>
        <View style={{ width: 52, height: 52, borderRadius: 18, backgroundColor: 'rgba(255,255,255,0.16)', alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="people-circle-outline" size={32} color={colors.cream} />
        </View>
        <View style={{ gap: 5 }}>
          <Text style={{ color: colors.cream, fontSize: 24, fontWeight: '800' }}>Financial assistance</Text>
          <Text style={{ color: '#FCE7D8', fontSize: 15, lineHeight: 22 }}>Get practical help with ÀJỌ, or share your skills with the community.</Text>
        </View>
        <View style={{ flexDirection: 'row', gap: 8, marginTop: 2 }}>
          <View style={{ flex: 1, borderRadius: 14, padding: 12, backgroundColor: 'rgba(255,255,255,0.12)' }}>
            <Text style={{ color: colors.cream, fontSize: 21, fontWeight: '800' }}>{directory.data?.length ?? 0}</Text>
            <Text style={{ color: '#FCE7D8', fontSize: 13 }}>Approved assistants</Text>
          </View>
          <View style={{ flex: 1, borderRadius: 14, padding: 12, backgroundColor: 'rgba(255,255,255,0.12)' }}>
            <Text style={{ color: colors.cream, fontSize: 21, fontWeight: '800' }}>{outgoing.filter((request) => request.status === 'REQUESTED').length}</Text>
            <Text style={{ color: '#FCE7D8', fontSize: 13 }}>Requests awaiting reply</Text>
          </View>
        </View>
      </LinearGradient>

      <Card style={{ flexDirection: 'row', gap: 12, backgroundColor: colors.accentLight, borderColor: colors.accent }}>
        <Ionicons name="information-circle-outline" size={24} color={colors.clay} />
        <View style={{ flex: 1, gap: 4 }}>
          <Text style={s.h3}>Clear fees, direct arrangement</Text>
          <Text style={s.muted}>Assistants set their own fee. Discuss and pay them directly; ÀJỌ does not collect or guarantee service fees. Only approved assistants are listed.</Text>
        </View>
      </Card>

      {profile?.status === 'PENDING' && (
        <Card style={{ borderColor: colors.accent }}>
          <View style={s.row}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Ionicons name="time-outline" size={22} color={colors.clay} />
              <Text style={s.h3}>Application under review</Text>
            </View>
            <StatusBadge status="PENDING" />
          </View>
          <Text style={s.body}>{profile.services}</Text>
          <Text style={s.muted}>Proposed fee · {money(profile.feeNaira)} per session</Text>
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
          <View style={s.row}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Ionicons name="checkmark-circle-outline" size={22} color={colors.green} />
              <Text style={s.h3}>Your assistant profile</Text>
            </View>
            <StatusBadge status="APPROVED" />
          </View>
          <Text style={s.body}>{profile.services}</Text>
          <Field label="Session fee (NGN)" value={rate ?? String(profile.feeNaira)} onChangeText={setRate} keyboardType="decimal-pad" />
          <Field label="Fee details (optional)" value={rateDetails ?? profile.feeDetails ?? ''} onChangeText={setRateDetails} maxLength={500} multiline />
          <Button title="Save fee details" icon="save-outline" variant="accent" onPress={saveRates} loading={busy} disabled={rate !== undefined && (!Number.isFinite(Number(rate)) || Number(rate) < 0 || Number(rate) > 1_000_000)} />
        </Card>
      )}

      {(!profile || profile.status === 'REJECTED') && (
        <Card style={{ gap: 12 }}>
          <View style={{ gap: 5 }}>
            <SectionTitle>{profile?.status === 'REJECTED' ? 'Update your application' : 'Offer your skills'}</SectionTitle>
            <Text style={s.muted}>Create a clear profile so people know what you can help with and what you charge.</Text>
          </View>
          <Field
            label="What can you help with?"
            value={applicationServices}
            onChangeText={setServices}
            placeholder="For example: using ÀJỌ, setting up a group, or recording contributions"
            multiline
            maxLength={2000}
          />
          <Field label="Fee per session (NGN)" value={applicationFee} onChangeText={setFee} placeholder="0" keyboardType="decimal-pad" />
          <Field
            label="Explain your fee (optional)"
            value={applicationFeeDetails}
            onChangeText={setFeeDetails}
            placeholder="What is included in one session?"
            maxLength={500}
            multiline
          />
          <Text style={s.muted}>Applications are reviewed before your profile appears in the directory.</Text>
          <Button title="Submit for approval" icon="paper-plane-outline" variant="accent" onPress={apply} loading={busy} disabled={!canSubmitApplication} />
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

      <SectionTitle>Find an assistant</SectionTitle>
      <Text style={s.muted}>Review their services and fee, then send a private request.</Text>
      {directory.data?.filter((item) => item.userId !== user?.id).map((item) => (
        <Card key={item.id} style={{ gap: 10 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <View style={{ width: 42, height: 42, borderRadius: 15, backgroundColor: colors.primaryLight, alignItems: 'center', justifyContent: 'center' }}>
              <Ionicons name="person-outline" size={22} color={colors.clay} />
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={s.h3}>{item.fullName}</Text>
              <Text style={{ ...s.muted, color: colors.green, fontWeight: '700' }}>Approved assistant</Text>
            </View>
          </View>
          <Text style={s.body}>{item.services}</Text>
          <View style={{ backgroundColor: colors.accentLight, borderRadius: 12, padding: 10 }}>
            <Text style={{ ...s.body, fontWeight: '700' }}>{money(item.feeNaira)} <Text style={s.muted}>per session</Text></Text>
            {item.feeDetails ? <Text style={s.muted}>{item.feeDetails}</Text> : null}
          </View>
          <Button title="Ask for assistance" icon="chatbubble-ellipses-outline" variant="outline" onPress={() => setAssistant(item)} />
        </Card>
      ))}
      {directory.data?.filter((item) => item.userId !== user?.id).length === 0 && (
        <Card style={{ alignItems: 'center', paddingVertical: 24 }}>
          <Ionicons name="search-outline" size={30} color={colors.muted} />
          <Text style={s.h3}>No assistants listed yet</Text>
          <Text style={[s.muted, { textAlign: 'center' }]}>Approved assistant profiles will appear here when available.</Text>
        </Card>
      )}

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
