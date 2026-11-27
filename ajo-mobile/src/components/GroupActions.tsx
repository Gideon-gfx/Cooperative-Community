import { useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';
import { api, errMsg } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { Alert } from './feedback';
import { Button, Sheet, s } from './ui';
import { colors, TAP } from '../theme';

interface Group {
  id: string;
  name: string;
  adminId: string;
}

interface GroupMember {
  id: string;
  fullName: string;
  role: string;
  collectorApproved: boolean;
  isAdmin: boolean;
}

function ActionRow({ title, icon, destructive, onPress }: { title: string; icon: React.ComponentProps<typeof Ionicons>['name']; destructive?: boolean; onPress: () => void }) {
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
      <Text style={[s.body, { flex: 1, color: destructive ? colors.warning : colors.text }]}>{title}</Text>
    </Pressable>
  );
}

export function GroupActionSheet({ group, onClose }: { group: Group | null; onClose: () => void }) {
  const { user } = useAuth();
  const qc = useQueryClient();
  const [confirmAction, setConfirmAction] = useState<'archive' | 'leave' | null>(null);
  const [transferOpen, setTransferOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const groupId = group?.id;
  const isAdmin = !!group && group.adminId === user?.id;
  const members = useQuery({
    queryKey: ['group-action-members', groupId],
    enabled: !!groupId && transferOpen,
    queryFn: async () => (await api.get<{ members: GroupMember[] }>(`/groups/${groupId}`)).data.members,
  });
  const successors = (members.data ?? []).filter((member) => !member.isAdmin && (member.role === 'ADMIN' || (member.role === 'COLLECTOR' && member.collectorApproved)));

  const close = () => {
    setConfirmAction(null);
    setTransferOpen(false);
    setReportOpen(false);
    onClose();
  };

  const finish = async (action: 'archive' | 'leave', newAdminId?: string) => {
    if (!groupId) return;
    setBusy(true);
    try {
      if (action === 'archive') await api.delete(`/groups/${groupId}`);
      else if (newAdminId) await api.post(`/groups/${groupId}/transfer-and-leave`, { newAdminId });
      else await api.delete(`/groups/${groupId}/membership`);
      await qc.invalidateQueries();
      setConfirmAction(null);
      setTransferOpen(false);
      close();
      Alert.alert(action === 'archive' ? 'Group archived' : 'You left the group', action === 'archive' ? 'The group is hidden from active lists. Its history and financial records are preserved.' : undefined);
    } catch (error) {
      Alert.alert(action === 'archive' ? 'Could not archive group' : 'Could not leave group', errMsg(error));
    } finally {
      setBusy(false);
    }
  };

  const submitReport = async () => {
    if (!groupId || reason.trim().length < 8) return;
    setBusy(true);
    try {
      await api.post(`/groups/${groupId}/report`, { reason: reason.trim() });
      setReason('');
      setReportOpen(false);
      close();
      Alert.alert('Report submitted', 'The platform team will review it.');
    } catch (error) {
      Alert.alert('Could not submit report', errMsg(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Sheet title={group ? group.name : 'Group actions'} visible={!!group && !confirmAction && !transferOpen && !reportOpen} onClose={close}>
        <View style={{ gap: 6 }}>
          {isAdmin && <ActionRow title="Delete group" icon="trash-outline" destructive onPress={() => setConfirmAction('archive')} />}
          <ActionRow title={isAdmin ? 'Transfer ownership & leave' : 'Leave group'} icon="exit-outline" destructive onPress={() => {
            if (isAdmin) setTransferOpen(true);
            else setConfirmAction('leave');
          }} />
          <ActionRow title="Report group" icon="flag-outline" onPress={() => setReportOpen(true)} />
        </View>
      </Sheet>

      <Sheet title={confirmAction === 'archive' ? 'Archive this group?' : 'Leave this group?'} visible={confirmAction !== null} onClose={close}>
        <View style={{ gap: 12 }}>
          <Text style={s.body}>{confirmAction === 'archive'
            ? 'The group will disappear from active group lists. Existing financial records are kept.'
            : 'You will lose access to this group and its active conversations.'}</Text>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Button title="Cancel" variant="outline" style={{ flex: 1 }} onPress={close} />
            <Button title={confirmAction === 'archive' ? 'Archive group' : 'Leave group'} variant="danger" loading={busy} style={{ flex: 1 }} onPress={() => void finish(confirmAction!)} />
          </View>
        </View>
      </Sheet>

      <Sheet title="Transfer ownership & leave" visible={transferOpen} onClose={close}>
        <Text style={s.muted}>Choose a group member with an approved Collector or Admin account to take over.</Text>
        {members.isLoading && <Text style={s.muted}>Loading members…</Text>}
        {members.isError && (
          <View style={{ gap: 8 }}>
            <Text style={[s.body, { color: colors.warning }]}>Could not load eligible members.</Text>
            <Button title="Try again" variant="outline" onPress={() => void members.refetch()} />
          </View>
        )}
        {!members.isLoading && !members.isError && successors.length === 0 && (
          <Text style={s.body}>No eligible Collector or Admin is in this group. Add one before transferring ownership.</Text>
        )}
        <ScrollView style={{ maxHeight: 340 }}>
          {successors.map((member) => (
            <View key={member.id} style={{ paddingVertical: 5 }}>
              <Button title={`${member.fullName} · ${member.role}`} variant="outline" loading={busy} onPress={() => void finish('leave', member.id)} />
            </View>
          ))}
        </ScrollView>
      </Sheet>

      <Sheet title="Report group" visible={reportOpen} onClose={close}>
        <View style={{ gap: 10 }}>
          <Text style={s.muted}>Tell us what happened. Reports are reviewed by the platform team.</Text>
          <TextInput
            value={reason}
            onChangeText={setReason}
            placeholder="Describe the issue (at least 8 characters)"
            multiline
            maxLength={1000}
            textAlignVertical="top"
            style={[s.input, { minHeight: 120 }]}
          />
          <Button title="Submit report" loading={busy} disabled={reason.trim().length < 8} onPress={() => void submitReport()} />
        </View>
      </Sheet>
    </>
  );
}
