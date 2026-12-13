import { useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { Animated, FlatList, Image, KeyboardAvoidingView, Linking, Modal, PanResponder, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { useHeaderHeight } from '@react-navigation/elements';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Alert } from '../../../components/feedback';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { AudioModule, RecordingPresets, setAudioModeAsync, useAudioPlayer, useAudioPlayerStatus, useAudioRecorder, useAudioRecorderState } from 'expo-audio';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';
import { api, errMsg, money, uploadFile } from '../../../api/client';
import { useAuth } from '../../../auth/AuthContext';
import { postOrQueue } from '../../../offline';
import { Button, Loading, Sheet, StatusBadge, s } from '../../../components/ui';
import { Chips, Field, TrustBadge, type Trust } from '../../../components/widgets';
import { pickDocument, pickImage } from '../../../components/pickers';
import { colors, TAP } from '../../../theme';

interface PollOption { id: string; label: string; votes: number }
interface Poll { id: string; title: string; status: string; options: PollOption[]; totalVotes: number; myVoteOptionId: string | null; winner: PollOption | null }
interface Receipt { poolTitle: string; recipientName: string; currency: string; totalCollected: number; platformFee: number; collectorFee: number; netPayout: number; receiptUrl: string | null; payoutMethod: string | null; payoutRef: string | null; recipientConfirmedAt: string | null; status: string }
interface Message {
  id: string; messageType: 'TEXT' | 'AUDIO' | 'RECEIPT' | 'POLL' | 'SYSTEM'; content: string | null; audioUrl: string | null;
  createdAt: string; sender: { id: string; fullName: string } | null; receipt?: Receipt | null; poll?: Poll | null;
  waveform?: number[]; deliveryStatus?: 'SENT' | 'DELIVERED'; isPinned?: boolean; isDeleted?: boolean; replyTo?: { id: string; senderName: string; preview: string; isDeleted: boolean } | null;
}

function Waveform({ samples, progress, color, playedColor }: { samples: number[]; progress?: number; color: string; playedColor: string }) {
  const values = samples.length ? samples : [0.2, 0.45, 0.7, 0.35, 0.85, 0.5, 0.3, 0.65, 0.4, 0.8, 0.25, 0.55, 0.75, 0.35, 0.6, 0.3, 0.9, 0.45, 0.7, 0.25, 0.55, 0.8, 0.4, 0.65];
  const bars = values.length > 42
    ? Array.from({ length: 42 }, (_, index) => values[Math.round(index * (values.length - 1) / 41)])
    : values;
  return (
    <View style={{ height: 30, flex: 1, flexDirection: 'row', alignItems: 'center', gap: 2 }}>
      {bars.map((sample, index) => (
        <View
          key={index}
          style={{
            flex: 1,
            minWidth: 2,
            height: 4 + Math.max(0, Math.min(1, sample)) * 22,
            borderRadius: 2,
            backgroundColor: progress !== undefined && index / bars.length <= progress ? playedColor : color,
          }}
        />
      ))}
    </View>
  );
}

function MessageAction({ icon, label, destructive, onPress }: { icon: React.ComponentProps<typeof Ionicons>['name']; label: string; destructive?: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => ({
      minHeight: TAP,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      paddingHorizontal: 12,
      borderRadius: 12,
      backgroundColor: pressed ? colors.primaryLight : colors.card,
    })}>
      <Ionicons name={icon} size={22} color={destructive ? colors.warning : colors.primary} />
      <Text style={[s.body, { flex: 1, color: destructive ? colors.warning : colors.text }]}>{label}</Text>
      <Ionicons name="chevron-forward" size={18} color={colors.muted} />
    </Pressable>
  );
}

function AttachmentAction({ icon, label, onPress }: { icon: React.ComponentProps<typeof Ionicons>['name']; label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => ({
      minHeight: TAP,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      paddingHorizontal: 12,
      borderRadius: 12,
      backgroundColor: pressed ? colors.primaryLight : colors.card,
    })}>
      <Ionicons name={icon} size={22} color={colors.primary} />
      <Text style={[s.body, { flex: 1 }]}>{label}</Text>
      <Ionicons name="chevron-forward" size={18} color={colors.muted} />
    </Pressable>
  );
}
interface GroupData {
  group: { id: string; name: string; adminId: string; currency: string; archivedAt?: string | null };
  members: { id: string; fullName: string; memberStatus: string; role: string; isAdmin: boolean; accountType: string; trust: Trust }[];
  collector: { verified: boolean; groups: number; completedPayouts: number; confirmedPayouts: number };
  isCollector: boolean;
  messages: Message[]; ajoPools: { id: string; title: string }[]; foodPools: { id: string }[];
}

const HISTORY_PAGE_SIZE = 50;

function ReceiptCard({ r }: { r: Receipt }) {
  const confirmed = !!r.recipientConfirmedAt;
  const disputed = r.status === 'DISPUTED';
  const statusText = disputed ? 'Payout disputed' : confirmed ? 'Payout confirmed by recipient' : 'Payout recorded: waiting for recipient';
  return (
    <View style={{ backgroundColor: '#fff', borderRadius: 16, borderWidth: 2, borderColor: disputed ? colors.warning : colors.primary, padding: 14, width: 300, gap: 4 }}>
      <View style={[s.row, { justifyContent: 'flex-start' }]}>
        <Ionicons name={disputed ? 'alert-circle-outline' : confirmed ? 'checkmark-circle-outline' : 'time-outline'} size={20} color={disputed ? colors.warning : colors.primary} />
        <Text style={[s.body, { flex: 1, color: disputed ? colors.warning : colors.primary, fontWeight: '800' }]}>{statusText}</Text>
      </View>
      <Text style={s.muted}>{r.poolTitle} · {r.recipientName}</Text>
      <Text style={{ fontSize: 30, fontWeight: '800', color: colors.primary }}>{money(r.netPayout, r.currency)}</Text>
      <Text style={s.muted}>Collected {money(r.totalCollected, r.currency)} · Collector fee {money(r.collectorFee, r.currency)}{r.platformFee > 0 ? ` · Service fee ${money(r.platformFee, r.currency)}` : ''}</Text>
      {r.payoutMethod && <Text style={s.muted}>Paid by {r.payoutMethod.toLowerCase()}{r.payoutRef ? ` · ${r.payoutRef}` : ''}</Text>}
      {r.receiptUrl && <Button title="Download Receipt" onPress={() => Linking.openURL(r.receiptUrl!)} style={{ marginTop: 8 }} />}
    </View>
  );
}

function PollCard({ poll, groupId }: { poll: Poll; groupId: string }) {
  const qc = useQueryClient();
  const [choice, setChoice] = useState<string | null>(null);
  const vote = useMutation({
    mutationFn: () => api.post(`/groups/polls/${poll.id}/vote`, { pollOptionId: choice }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['group', groupId] }),
    onError: (e) => Alert.alert('Vote failed', errMsg(e)),
  });
  const open = poll.status === 'OPEN';
  const canVote = open && !poll.myVoteOptionId;
  return (
    <View style={{ backgroundColor: '#fff', borderRadius: 16, borderWidth: 2, borderColor: colors.accent, padding: 14, width: 300, gap: 8 }}>
      <View style={[s.row, { justifyContent: 'flex-start' }]}>
        <Ionicons name="stats-chart-outline" size={20} color={colors.primary} />
        <Text style={[s.h3, { flex: 1 }]}>{poll.title}</Text>
      </View>
      {poll.options.map((o) => {
        const pct = poll.totalVotes ? Math.round((o.votes / poll.totalVotes) * 100) : 0;
        const selected = choice === o.id || poll.myVoteOptionId === o.id;
        return (
          <Pressable key={o.id} disabled={!canVote} onPress={() => setChoice(o.id)} style={{ minHeight: TAP, borderRadius: 12, borderWidth: 2, borderColor: selected ? colors.primary : colors.border, overflow: 'hidden', justifyContent: 'center' }}>
            <View style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: `${pct}%`, backgroundColor: colors.accentLight }} />
            <View style={[s.row, { paddingHorizontal: 12 }]}><Text style={s.body}>{o.label}</Text><Text style={{ fontWeight: '700' }}>{pct}% ({o.votes})</Text></View>
          </Pressable>
        );
      })}
      {canVote && <Button title="Vote" disabled={!choice} loading={vote.isPending} onPress={() => vote.mutate()} />}
      {poll.myVoteOptionId && open && (
        <View style={[s.row, { justifyContent: 'flex-start' }]}>
          <Ionicons name="checkmark-circle-outline" size={18} color={colors.green} />
          <Text style={s.muted}>You voted</Text>
        </View>
      )}
      {!open && poll.winner && <Text style={[s.body, { color: colors.primary, fontWeight: '700' }]}>Winner: {poll.winner.label}</Text>}
    </View>
  );
}

function VoiceNote({ url, mine, waveform }: { url: string; mine: boolean; waveform?: number[] }) {
  const player = useAudioPlayer(url);
  const status = useAudioPlayerStatus(player);
  const progress = status.duration > 0 ? Math.min(1, status.currentTime / status.duration) : 0;
  return (
    <Pressable onPress={() => (status.playing ? player.pause() : player.play())} accessibilityRole="button" accessibilityLabel={status.playing ? 'Pause voice note' : 'Play voice note'} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: TAP, minWidth: 210 }}>
      <Ionicons name={status.playing ? 'pause-circle-outline' : 'play-circle-outline'} size={28} color={mine ? '#fff' : colors.primary} />
      <Waveform samples={waveform ?? []} progress={progress} color={mine ? 'rgba(255,255,255,0.5)' : colors.border} playedColor={mine ? '#fff' : colors.primary} />
      <Text style={{ color: mine ? '#fff' : colors.text, fontSize: 12, minWidth: 32, textAlign: 'right' }}>{status.duration ? `${Math.round(status.duration)}s` : 'Voice'}</Text>
    </Pressable>
  );
}

function linkedText(content: string, color: string) {
  const urlPattern = /https?:\/\/[^\s]+/g;
  const children: React.ReactNode[] = [];
  let cursor = 0;
  let match: RegExpExecArray | null;
  while ((match = urlPattern.exec(content)) !== null) {
    const rawUrl = match[0];
    const url = rawUrl.replace(/[.,!?;:)\]]+$/, '');
    if (!url) continue;
    if (match.index > cursor) children.push(content.slice(cursor, match.index));
    const trailing = rawUrl.slice(url.length);
    children.push(
      <Text
        key={`${match.index}-${url}`}
        accessibilityRole="link"
        style={{ color, textDecorationLine: 'underline' }}
        onPress={() => { void Linking.openURL(url).catch((error: unknown) => Alert.alert('Could not open link', errMsg(error))); }}
      >
        {url}
      </Text>,
    );
    if (trailing) children.push(trailing);
    cursor = match.index + rawUrl.length;
  }
  if (cursor < content.length) children.push(content.slice(cursor));
  return children.length ? children : content;
}

function Bubble({ m, mine, groupId, onViewImage }: { m: Message; mine: boolean; groupId: string; onViewImage: (url: string) => void }) {
  if (m.messageType === 'SYSTEM') {
    return <View style={{ alignSelf: 'center', maxWidth: '90%', backgroundColor: '#E5E7EB', borderRadius: 16, paddingHorizontal: 14, paddingVertical: 8 }}><Text style={{ textAlign: 'center', color: '#374151' }}>{m.content}</Text></View>;
  }
  const isLink = /^https?:\/\/\S+$/.test(m.content ?? '');
  const isImage = /\.(jpe?g|png|webp|heic)(?:\?.*)?$/i.test(m.content ?? '');
  const fg = mine ? '#fff' : colors.text;
  return (
    <View style={{ alignItems: mine ? 'flex-end' : 'flex-start' }}>
      {!mine && <Text style={{ color: colors.primary, fontWeight: '700', marginBottom: 2 }}>{m.sender?.fullName ?? 'ÀJỌ'}</Text>}
      {m.messageType === 'RECEIPT' && m.receipt ? <ReceiptCard r={m.receipt} />
        : m.messageType === 'POLL' && m.poll ? <PollCard poll={m.poll} groupId={groupId} />
        : (
          <View style={{ maxWidth: '85%', borderRadius: 16, paddingHorizontal: 14, paddingVertical: 8, backgroundColor: mine ? colors.primary : '#fff', borderWidth: mine ? 0 : 1, borderColor: colors.border }}>
            {m.isPinned && (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginBottom: 4 }}>
                <Ionicons name="pin-outline" size={14} color={fg} />
                <Text style={{ color: fg, fontSize: 12 }}>Pinned</Text>
              </View>
            )}
            {m.replyTo && (
              <View style={{ borderLeftWidth: 2, borderLeftColor: mine ? colors.gold : colors.primary, paddingLeft: 8, marginBottom: 6 }}>
                <Text style={{ color: fg, fontSize: 12, fontWeight: '700' }}>{m.replyTo.senderName}</Text>
                <Text style={{ color: fg, fontSize: 13 }} numberOfLines={1}>{m.replyTo.preview}</Text>
              </View>
            )}
            {m.isDeleted ? <Text style={{ color: fg, fontSize: 15, fontStyle: 'italic' }}>This message was deleted</Text>
              : m.messageType === 'AUDIO' && m.audioUrl ? <VoiceNote url={m.audioUrl} mine={mine} waveform={m.waveform} />
              : isImage ? (
                <Pressable onPress={() => onViewImage(m.content!)} accessibilityRole="imagebutton" accessibilityLabel="View image attachment">
                  <Image source={{ uri: m.content! }} resizeMode="cover" style={{ width: 240, height: 190, borderRadius: 10 }} />
                </Pressable>
              )
              : isLink ? (
                <Pressable onPress={() => { void Linking.openURL(m.content!).catch((error: unknown) => Alert.alert('Could not open attachment', errMsg(error))); }} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Ionicons name="document-attach-outline" size={18} color={fg} />
                  <Text style={{ color: fg, textDecorationLine: 'underline', fontSize: 17 }}>Attachment</Text>
                </Pressable>
              ) : <Text style={{ color: fg, fontSize: 17 }}>{linkedText(m.content ?? '', fg)}</Text>}
          </View>
        )}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 2 }}>
        <Text style={{ fontSize: 12, color: colors.muted }}>{new Date(m.createdAt).toLocaleTimeString('en-NG', { hour: '2-digit', minute: '2-digit' })}</Text>
        {mine && (
          <Text style={{ fontSize: 12, color: m.deliveryStatus === 'DELIVERED' ? colors.primary : colors.muted }}>
            {m.deliveryStatus === 'DELIVERED' ? '✓✓ Delivered' : '✓ Sent'}
          </Text>
        )}
      </View>
    </View>
  );
}

function MessageRow({ m, mine, groupId, onReply, onLongPress, onViewImage }: {
  m: Message;
  mine: boolean;
  groupId: string;
  onReply: (message: Message) => void;
  onLongPress: (message: Message) => void;
  onViewImage: (url: string) => void;
}) {
  const [translateX] = useState(() => new Animated.Value(0));
  const panResponder = useMemo(() => PanResponder.create({
    onMoveShouldSetPanResponder: (_event, gesture) => m.messageType !== 'SYSTEM' && gesture.dx > 12 && gesture.dx > Math.abs(gesture.dy) * 1.3,
    onPanResponderMove: (_event, gesture) => translateX.setValue(Math.min(96, Math.max(0, gesture.dx))),
    onPanResponderRelease: (_event, gesture) => {
      if (gesture.dx > 72) onReply(m);
      Animated.spring(translateX, { toValue: 0, useNativeDriver: true, speed: 28, bounciness: 4 }).start();
    },
    onPanResponderTerminate: () => Animated.spring(translateX, { toValue: 0, useNativeDriver: true }).start(),
  }), [m, onReply, translateX]);

  return (
    <Animated.View {...panResponder.panHandlers} style={{ transform: [{ translateX }] }}>
      <Pressable disabled={m.messageType === 'SYSTEM'} delayLongPress={350} onLongPress={() => onLongPress(m)}>
        <Bubble m={m} groupId={groupId} mine={mine} onViewImage={onViewImage} />
      </Pressable>
    </Animated.View>
  );
}

const POLL_TYPES = [
  { value: 'AJO_AMOUNT', label: 'Àjọ amount' }, { value: 'AJO_SCHEDULE', label: 'Àjọ schedule' },
  { value: 'FOOD_BUDGET', label: 'Food budget' }, { value: 'FOOD_ITEMS', label: 'Food items' },
] as const;

export default function GroupChat() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { user, t } = useAuth();
  const router = useRouter();
  const headerHeight = useHeaderHeight();
  const qc = useQueryClient();
  const [text, setText] = useState('');
  const [members, setMembers] = useState(false);
  const [pollOpen, setPollOpen] = useState(false);
  const [attachmentsOpen, setAttachmentsOpen] = useState(false);
  const [selectedMessage, setSelectedMessage] = useState<Message | null>(null);
  const [replyTo, setReplyTo] = useState<Message | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [pollTitle, setPollTitle] = useState('');
  const [pollType, setPollType] = useState<(typeof POLL_TYPES)[number]['value']>('FOOD_ITEMS');
  const [pollOpts, setPollOpts] = useState(['', '']);
  const [history, setHistory] = useState<{ groupId: string; messages: Message[]; hasMore: boolean }>({
    groupId: String(id),
    messages: [],
    hasMore: true,
  });
  const [loadingHistory, setLoadingHistory] = useState(false);
  const historyRequestInFlight = useRef(false);
  const recorder = useAudioRecorder({ ...RecordingPresets.HIGH_QUALITY, isMeteringEnabled: true });
  const recorderStatus = useAudioRecorderState(recorder, 200);
  const [recording, setRecording] = useState(false);
  const [recordingPaused, setRecordingPaused] = useState(false);
  const [recordingWaveform, setRecordingWaveform] = useState<number[]>([]);
  const [voiceBusy, setVoiceBusy] = useState(false);
  const inputRef = useRef<ComponentRef<typeof TextInput>>(null);

  useEffect(() => {
    if (!recording || recordingPaused || recorderStatus.metering === undefined) return;
    const level = Math.max(0.06, Math.min(1, (recorderStatus.metering + 60) / 60));
    const frame = requestAnimationFrame(() => setRecordingWaveform((samples) => [...samples.slice(-119), level]));
    return () => cancelAnimationFrame(frame);
  }, [recording, recordingPaused, recorderStatus.durationMillis, recorderStatus.metering]);
  const { data, isLoading } = useQuery({
    queryKey: ['group', id],
    queryFn: async () => (await api.get<GroupData>(`/groups/${id}`)).data,
    refetchInterval: 6000,
  });
  const groupId = String(id);
  const olderMessages = history.groupId === groupId ? history.messages : [];
  const messages = useMemo(() => {
    const byId = new Map<string, Message>();
    for (const message of olderMessages) byId.set(message.id, message);
    for (const message of data?.messages ?? []) byId.set(message.id, message);
    return [...byId.values()].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt) || b.id.localeCompare(a.id));
  }, [data?.messages, olderMessages]);
  const canLoadOlder = history.groupId === groupId ? history.hasMore : (data?.messages.length ?? 0) === HISTORY_PAGE_SIZE;
  const loadOlderMessages = async () => {
    if (!data || !canLoadOlder || historyRequestInFlight.current || messages.length === 0) return;
    historyRequestInFlight.current = true;
    setLoadingHistory(true);
    try {
      const before = messages[messages.length - 1].id;
      const { data: page } = await api.get<{ messages: Message[] }>(`/groups/${id}/messages`, {
        params: { before, limit: HISTORY_PAGE_SIZE },
      });
      setHistory((current) => {
        const previous = current.groupId === groupId ? current.messages : [];
        const byId = new Map(previous.map((message) => [message.id, message]));
        for (const message of page.messages) byId.set(message.id, message);
        const older = [...byId.values()].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt) || b.id.localeCompare(a.id));
        return { groupId, messages: older, hasMore: page.messages.length === HISTORY_PAGE_SIZE };
      });
    } catch (error) {
      Alert.alert('Could not load older messages', errMsg(error));
    } finally {
      historyRequestInFlight.current = false;
      setLoadingHistory(false);
    }
  };
  const refresh = () => qc.invalidateQueries({ queryKey: ['group', id] });
  const send = useMutation({
    mutationFn: (body: { content?: string; audioUrl?: string; messageType: 'TEXT' | 'AUDIO'; replyToId?: string; waveform?: number[] }) => postOrQueue('post', `/groups/${id}/messages`, body, 'message'),
    onSuccess: (r) => { if (r.queued) Alert.alert(t('queued')); refresh(); },
    onError: (e) => Alert.alert('Not sent', errMsg(e)),
  });

  if (isLoading || !data) return <Loading />;

  const submit = () => {
    if (!text.trim()) return;
    send.mutate({ content: text.trim(), messageType: 'TEXT', ...(replyTo ? { replyToId: replyTo.id } : {}) });
    setText('');
    setReplyTo(null);
  };
  const attach = async (pick: typeof pickImage) => {
    setAttachmentsOpen(false);
    try {
      const file = await pick();
      if (file) {
        send.mutate({ content: await uploadFile(file), messageType: 'TEXT', ...(replyTo ? { replyToId: replyTo.id } : {}) });
        setReplyTo(null);
      }
    } catch (e) { Alert.alert('Upload failed', errMsg(e)); }
  };
  const startRecording = async () => {
    try {
      const perm = await AudioModule.requestRecordingPermissionsAsync();
      if (!perm.granted) return Alert.alert('Microphone needed', 'Allow the microphone to send voice notes.');
      setRecordingWaveform([]);
      setRecordingPaused(false);
      await setAudioModeAsync({ playsInSilentMode: true, allowsRecording: true });
      await recorder.prepareToRecordAsync();
      recorder.record();
      setRecording(true);
    } catch (e) { setRecording(false); Alert.alert('Voice note failed', errMsg(e)); }
  };
  const toggleRecordingPause = () => {
    if (recordingPaused) recorder.record();
    else recorder.pause();
    setRecordingPaused((paused) => !paused);
  };
  const discardRecording = async () => {
    try {
      await recorder.stop();
      setRecording(false);
      setRecordingPaused(false);
      setRecordingWaveform([]);
      await setAudioModeAsync({ allowsRecording: false });
    } catch (e) { Alert.alert('Could not discard voice note', errMsg(e)); }
  };
  const sendRecording = async () => {
    setVoiceBusy(true);
    try {
      await recorder.stop();
      setRecording(false);
      setRecordingPaused(false);
      await setAudioModeAsync({ allowsRecording: false });
      if (recorder.uri) {
        const audioUrl = await uploadFile({ uri: recorder.uri, name: 'voice.m4a', type: 'audio/mp4' });
        send.mutate({
          audioUrl,
          messageType: 'AUDIO',
          waveform: recordingWaveform,
          ...(replyTo ? { replyToId: replyTo.id } : {}),
        });
        setReplyTo(null);
      }
    } catch (e) {
      setRecording(false);
      Alert.alert('Voice note failed', errMsg(e));
    } finally { setVoiceBusy(false); }
  };
  const replyToMessage = (message: Message) => {
    setReplyTo(message);
    setSelectedMessage(null);
    requestAnimationFrame(() => inputRef.current?.focus());
  };
  const deleteMessage = async (message: Message) => {
    setSelectedMessage(null);
    try {
      await api.delete(`/groups/${id}/messages/${message.id}`);
      refresh();
    } catch (e) { Alert.alert('Could not delete message', errMsg(e)); }
  };
  const togglePin = async (message: Message) => {
    setSelectedMessage(null);
    try {
      await api.patch(`/groups/${id}/messages/${message.id}/pin`, { pinned: !message.isPinned });
      refresh();
    } catch (e) { Alert.alert('Could not update pinned message', errMsg(e)); }
  };
  const createPoll = async () => {
    const options = pollOpts.map((o) => o.trim()).filter(Boolean).map((o) => ({ label: o, value: o }));
    try {
      await api.post('/groups/polls/create', { groupId: id, title: pollTitle.trim(), pollType, options });
      setPollOpen(false); setPollTitle(''); setPollOpts(['', '']); refresh();
    } catch (e) { Alert.alert('Error', errMsg(e)); }
  };

  return (
    <SafeAreaView style={{ flex: 1 }} edges={['bottom']}>
      <KeyboardAvoidingView
        style={{ flex: 1, backgroundColor: '#EFEAE2' }}
        behavior={Platform.OS === 'ios' || Platform.OS === 'android' ? 'padding' : undefined}
        keyboardVerticalOffset={headerHeight}
      >
        <View style={{ backgroundColor: colors.primary, padding: 10, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <View style={{ flex: 1 }}>
            <Text style={{ color: '#fff', fontSize: 18, fontWeight: '800' }} numberOfLines={1}>{data.group.name}</Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              {data.collector.verified && <Ionicons name="checkmark-circle" size={15} color="#fff" />}
              <Text style={{ color: 'rgba(255,255,255,0.85)', fontSize: 13 }}>{data.group.archivedAt ? 'Archived group · history only' : `${data.collector.verified ? 'Verified collector' : 'Collector'} · ${data.collector.confirmedPayouts}/${data.collector.completedPayouts} payouts confirmed`}</Text>
            </View>
          </View>
          <Pressable onPress={() => setMembers(true)} accessibilityLabel={`${data.members.length} members`} style={{ minHeight: 40, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: 'rgba(255,255,255,0.2)', borderRadius: 10 }}>
            <Ionicons name="people-outline" size={19} color="#fff" />
            <Text style={{ color: '#fff', fontWeight: '700' }}>{data.members.length}</Text>
          </Pressable>
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={{ padding: 8, gap: 8 }}>
          {data.ajoPools.map((p) => <Pressable key={p.id} onPress={() => router.push(`/ajo/${p.id}`)} style={[chip, chipRow]}><Ionicons name="wallet-outline" size={17} color={colors.text} /><Text style={chipText}>{p.title}</Text></Pressable>)}
          {data.foodPools.map((p) => <Pressable key={p.id} onPress={() => router.push(`/food/${p.id}`)} style={[chip, chipRow]}><Ionicons name="cart-outline" size={17} color={colors.text} /><Text style={chipText}>Food pool</Text></Pressable>)}
        </ScrollView>

        <FlatList
          style={{ flex: 1 }}
          inverted
          data={messages}
          keyboardShouldPersistTaps="handled"
          keyExtractor={(m) => m.id}
          contentContainerStyle={{ padding: 12, gap: 12 }}
          ListFooterComponent={() => (
            <View style={{ alignItems: 'center', paddingVertical: 12 }}>
              {loadingHistory ? <Text style={s.muted}>Loading older messages…</Text> : canLoadOlder ? (
                <Pressable onPress={() => void loadOlderMessages()} accessibilityRole="button" accessibilityLabel="Load older messages">
                  <Text style={{ color: colors.primary, fontWeight: '700' }}>Load older messages</Text>
                </Pressable>
              ) : <Text style={s.muted}>You&apos;re at the beginning of your group history.</Text>}
            </View>
          )}
          renderItem={({ item }) => (
            <MessageRow
              m={item}
              groupId={data.group.id}
              mine={item.sender?.id === user?.id}
              onReply={replyToMessage}
              onLongPress={setSelectedMessage}
              onViewImage={setImagePreview}
            />
          )}
        />

        {data.group.archivedAt ? <Text style={{ padding: 12, textAlign: 'center', color: colors.muted }}>This group is archived. Its history remains available, but new messages are disabled.</Text> : <View style={{ flexShrink: 0, padding: 8, paddingBottom: Platform.OS === 'ios' ? 4 : 8, gap: 6, backgroundColor: '#fff' }}>
          {replyTo && (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 10, paddingVertical: 6, borderLeftWidth: 3, borderLeftColor: colors.primary, backgroundColor: colors.card, borderRadius: 8 }}>
              <Ionicons name="arrow-undo-outline" size={18} color={colors.primary} />
              <View style={{ flex: 1 }}>
                <Text style={{ color: colors.primary, fontWeight: '700' }}>Replying to {replyTo.sender?.fullName ?? 'message'}</Text>
                <Text style={s.muted} numberOfLines={1}>{replyTo.isDeleted ? 'Message deleted' : replyTo.messageType === 'AUDIO' ? 'Voice note' : replyTo.content ?? 'Attachment'}</Text>
              </View>
              <Pressable onPress={() => setReplyTo(null)} accessibilityRole="button" accessibilityLabel="Cancel reply" style={iconBtn}>
                <Ionicons name="close" size={20} color={colors.muted} />
              </Pressable>
            </View>
          )}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            {recording ? (
              <>
                <Pressable onPress={() => void discardRecording()} accessibilityRole="button" accessibilityLabel="Delete voice note" style={iconBtn}>
                  <Ionicons name="trash-outline" size={22} color={colors.warning} />
                </Pressable>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Waveform samples={recordingWaveform} color={colors.border} playedColor={colors.primary} />
                  <Text style={{ color: colors.muted, fontSize: 12, textAlign: 'center' }}>{Math.floor(recorderStatus.durationMillis / 1000)}s{recordingPaused ? ' · Paused' : ' · Recording'}</Text>
                </View>
                <Pressable onPress={toggleRecordingPause} accessibilityRole="button" accessibilityLabel={recordingPaused ? 'Resume voice note' : 'Pause voice note'} style={iconBtn}>
                  <Ionicons name={recordingPaused ? 'play-outline' : 'pause-outline'} size={23} color={colors.primary} />
                </Pressable>
                <Pressable onPress={() => void sendRecording()} disabled={voiceBusy} accessibilityRole="button" accessibilityLabel="Send voice note" style={[iconBtn, { backgroundColor: colors.primary, borderRadius: 24, opacity: voiceBusy ? 0.6 : 1 }]}>
                  <Ionicons name="send" size={19} color="#fff" />
                </Pressable>
              </>
            ) : (
              <>
                <Pressable onPress={() => setAttachmentsOpen(true)} accessibilityRole="button" accessibilityLabel="Attachments" style={iconBtn}>
                  <Ionicons name="attach-outline" size={25} color={colors.primary} />
                </Pressable>
                <TextInput ref={inputRef} style={[s.input, { flex: 1 }]} placeholder="Type a message" value={text} onChangeText={setText} onSubmitEditing={submit} returnKeyType="send" />
                {text.trim() ? <Button title={t('send')} onPress={submit} loading={send.isPending} /> : (
                  <Pressable onPress={() => void startRecording()} accessibilityRole="button" accessibilityLabel="Record voice note" style={[iconBtn, { backgroundColor: colors.primary, borderRadius: 24 }]}>
                    <Ionicons name="mic-outline" size={23} color="#fff" />
                  </Pressable>
                )}
              </>
            )}
          </View>
        </View>}

        <Sheet title="Share with group" visible={attachmentsOpen} onClose={() => setAttachmentsOpen(false)}>
          <View style={{ gap: 6 }}>
            <AttachmentAction icon="images-outline" label="Gallery" onPress={() => void attach(pickImage)} />
            <AttachmentAction icon="document-text-outline" label="Document" onPress={() => void attach(pickDocument)} />
            <AttachmentAction icon="alert-circle-outline" label={t('disputes')} onPress={() => { setAttachmentsOpen(false); router.push('/disputes'); }} />
            {data.isCollector && <AttachmentAction icon="stats-chart-outline" label="Poll" onPress={() => { setAttachmentsOpen(false); setPollOpen(true); }} />}
          </View>
        </Sheet>

        {selectedMessage && (
          <Sheet title="Message options" visible onClose={() => setSelectedMessage(null)}>
            <View style={{ gap: 6 }}>
              <MessageAction icon="arrow-undo-outline" label="Reply" onPress={() => replyToMessage(selectedMessage)} />
              {!selectedMessage.isDeleted && <MessageAction icon="pin-outline" label={selectedMessage.isPinned ? 'Unpin' : 'Pin'} onPress={() => void togglePin(selectedMessage)} />}
              {!selectedMessage.isDeleted && selectedMessage.sender?.id === user?.id && (
                <MessageAction icon="trash-outline" label="Delete for everyone" destructive onPress={() => void deleteMessage(selectedMessage)} />
              )}
            </View>
          </Sheet>
        )}

        <Sheet title={`Members (${data.members.length})`} visible={members} onClose={() => setMembers(false)}>
          <ScrollView style={{ maxHeight: 420 }}>
            {data.members.map((m) => (
              <View key={m.id} style={{ minHeight: TAP, paddingVertical: 6, gap: 4 }}>
                <View style={s.row}>
                  <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <Text style={[s.body, { flexShrink: 1 }]}>{m.fullName}{m.isAdmin ? ' (Collector)' : ''}</Text>
                    {m.accountType === 'ASSISTED' && <Ionicons name="call-outline" size={16} color={colors.muted} />}
                  </View>
                  <StatusBadge status={m.memberStatus} />
                </View>
                <TrustBadge trust={m.trust} />
              </View>
            ))}
          </ScrollView>
          {data.isCollector && <Button title="Manage members" variant="outline" onPress={() => { setMembers(false); router.push(`/groups/${id}/members`); }} />}
        </Sheet>

        <Sheet title="New poll" visible={pollOpen} onClose={() => setPollOpen(false)}>
          <ScrollView style={{ maxHeight: 460 }} contentContainerStyle={{ gap: 10 }}>
            <Field label="Question" value={pollTitle} onChangeText={setPollTitle} />
            <Chips value={pollType} onChange={setPollType} options={[...POLL_TYPES]} />
            {pollOpts.map((o, i) => <Field key={i} label={`Option ${i + 1}`} value={o} onChangeText={(v) => setPollOpts((p) => p.map((x, j) => (j === i ? v : x)))} />)}
            {pollOpts.length < 5 && <Button title="+ Add option" variant="outline" onPress={() => setPollOpts((p) => [...p, ''])} />}
            <Button title="Post poll" disabled={pollTitle.trim().length < 3 || pollOpts.filter((o) => o.trim()).length < 2} onPress={createPoll} />
          </ScrollView>
        </Sheet>

        <Modal visible={imagePreview !== null} transparent animationType="fade" onRequestClose={() => setImagePreview(null)}>
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.94)' }}>
            <Pressable onPress={() => setImagePreview(null)} style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 }} accessibilityLabel="Close image preview" />
            {imagePreview && <Image source={{ uri: imagePreview }} resizeMode="contain" style={{ width: '100%', height: '82%' }} />}
            <Pressable onPress={() => setImagePreview(null)} accessibilityRole="button" accessibilityLabel="Close image preview" style={{ position: 'absolute', top: 24, right: 20, width: TAP, height: TAP, alignItems: 'center', justifyContent: 'center' }}>
              <Ionicons name="close-circle" size={30} color="#fff" />
            </Pressable>
          </View>
        </Modal>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const chip = { minHeight: 40, paddingHorizontal: 14, justifyContent: 'center' as const, backgroundColor: colors.accent, borderRadius: 10 };
const chipText = { fontWeight: '700' as const };
const iconBtn = { width: TAP, height: TAP, alignItems: 'center' as const, justifyContent: 'center' as const };
const chipRow = { flexDirection: 'row' as const, alignItems: 'center' as const, gap: 6 };
