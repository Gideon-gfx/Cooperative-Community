import { useState } from 'react';
import { Text, View } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { format } from 'date-fns';
import { api, errMsg } from '../api/client';
import { Alert } from './feedback';
import { Button, Card, s } from './ui';

export interface GroupJoinRequest {
  id: string;
  createdAt: string;
  group: { id: string; name: string; description: string | null; country: string; archivedAt: string | null };
  requestedBy: { id: string; fullName: string };
}

export function useGroupJoinRequests() {
  return useQuery({
    queryKey: ['my-group-join-requests'],
    queryFn: async () => (await api.get<{ requests: GroupJoinRequest[] }>('/groups/my-member-requests')).data.requests,
    refetchInterval: 30_000,
  });
}

export function GroupJoinRequestCard({ request }: { request: GroupJoinRequest }) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);

  const respond = async (decision: 'ACCEPT' | 'DECLINE') => {
    setBusy(true);
    try {
      await api.post(`/groups/member-requests/${request.id}/respond`, { decision });
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['my-group-join-requests'] }),
        qc.invalidateQueries({ queryKey: ['my-groups'] }),
        qc.invalidateQueries({ queryKey: ['group-detail'] }),
        qc.invalidateQueries({ queryKey: ['ajo-pool-members'] }),
      ]);
    } catch (error) {
      Alert.alert('Could not update request', errMsg(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card style={{ gap: 8 }}>
      <Text style={s.h3}>Group invitation: {request.group.name}</Text>
      <Text style={s.body}>{request.requestedBy.fullName} invited you to join this group.</Text>
      {request.group.description ? <Text style={s.muted}>{request.group.description}</Text> : null}
      <Text style={s.muted}>Received {format(new Date(request.createdAt), 'd MMM yyyy')}</Text>
      {request.group.archivedAt && <Text style={s.muted}>This group has been archived; you cannot join it.</Text>}
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Button title="Accept" style={{ flex: 1 }} onPress={() => respond('ACCEPT')} loading={busy} disabled={!!request.group.archivedAt} />
        <Button title="Decline" style={{ flex: 1 }} variant="outline" onPress={() => respond('DECLINE')} disabled={busy} />
      </View>
    </Card>
  );
}
