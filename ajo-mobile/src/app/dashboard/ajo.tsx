import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';
import { format } from 'date-fns';
import { api, errMsg, money } from '../../api/client';
import { useAuth } from '../../auth/AuthContext';
import { Alert } from '../../components/feedback';
import { Button, Card, Loading, Screen, Sheet, StatusBadge, s } from '../../components/ui';
import { colors, fonts, TAP } from '../../theme';

interface AjoCard {
  id: string;
  title: string;
  groupName: string;
  currency: string;
  status: string;
  amountPerMember: number;
  isCollector?: boolean;
  myCollectionDate: string | null;
  nextDueAt: string | null;
}

const fmt = (d: string | null | undefined) => (d ? format(new Date(d), 'd MMM yyyy') : '—');

// Àjọ · Money: the rotating-savings pools I am in.
export default function AjoTab() {
  const { t, user } = useAuth();
  const router = useRouter();
  const qc = useQueryClient();
  const [actionPool, setActionPool] = useState<AjoCard | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);

  const ajo = useQuery({ queryKey: ['my-ajo'], queryFn: async () => (await api.get<{ pools: AjoCard[] }>('/ajo/my-pools')).data });
  if (ajo.isLoading) return <Loading />;
  const pools = ajo.data?.pools ?? [];

  const closeSheet = () => {
    setConfirmDelete(false);
    setActionPool(null);
  };

  const handleDelete = async () => {
    if (!actionPool) return;
    setBusy(true);
    try {
      await api.delete(`/ajo/pools/${actionPool.id}`);
      await qc.invalidateQueries();
      const deletedTitle = actionPool.title;
      closeSheet();
      Alert.alert('Pool deleted', `"${deletedTitle}" has been removed.`);
    } catch (error) {
      Alert.alert('Could not delete pool', errMsg(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <Text style={[s.muted, { fontFamily: fonts.mono, letterSpacing: 1.5, color: colors.clay }]}>{t('kickerMoney')}</Text>
      <Text style={s.h1}>{t('myAjo')}</Text>
      {pools.length ? pools.map((p) => {
        const canManage = !!p.isCollector || user?.role === 'ADMIN';
        return (
          <Pressable
            key={p.id}
            delayLongPress={450}
            onPress={() => router.push(`/ajo/${p.id}`)}
            onLongPress={() => { if (canManage) setActionPool(p); }}
            accessibilityHint={canManage ? 'Long press for pool actions' : undefined}
          >
            <Card>
              <View style={s.row}><Text style={s.h3}>{p.title}</Text><StatusBadge status={p.status} /></View>
              <Text style={s.muted}>{p.groupName}</Text>
              <Text style={{ fontFamily: fonts.mono, fontSize: 22, color: colors.cocoa }}>{money(p.amountPerMember, p.currency)}</Text>
              <Text style={s.body}>{t('nextDue')}: <Text style={{ fontFamily: fonts.bodyBold }}>{fmt(p.nextDueAt)}</Text></Text>
              <Text style={s.body}>{t('youCollect')}: <Text style={{ fontFamily: fonts.bodyBold }}>{fmt(p.myCollectionDate)}</Text></Text>
            </Card>
          </Pressable>
        );
      }) : <Text style={s.muted}>{t('noAjo')}</Text>}

      <Sheet title={actionPool ? actionPool.title : 'Pool actions'} visible={!!actionPool && !confirmDelete} onClose={closeSheet}>
        <View style={{ gap: 6 }}>
          <Pressable
            onPress={() => setConfirmDelete(true)}
            accessibilityRole="button"
            style={({ pressed }) => ({
              minHeight: TAP,
              flexDirection: 'row',
              alignItems: 'center',
              gap: 12,
              paddingHorizontal: 12,
              borderRadius: 12,
              backgroundColor: pressed ? colors.primaryLight : colors.card,
            })}
          >
            <Ionicons name="trash-outline" size={22} color={colors.warning} />
            <Text style={[s.body, { flex: 1, color: colors.warning }]}>Delete pool</Text>
          </Pressable>
        </View>
      </Sheet>

      <Sheet title="Delete this pool?" visible={!!actionPool && confirmDelete} onClose={closeSheet}>
        <View style={{ gap: 12 }}>
          <Text style={s.body}>
            This permanently deletes <Text style={{ fontFamily: fonts.bodyBold }}>{actionPool?.title}</Text> and its rotation schedule. Pools can only be deleted before any member starts paying.
          </Text>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Button title="Cancel" variant="outline" style={{ flex: 1 }} onPress={closeSheet} />
            <Button title="Delete pool" variant="danger" loading={busy} style={{ flex: 1 }} onPress={handleDelete} />
          </View>
        </View>
      </Sheet>
    </Screen>
  );
}
