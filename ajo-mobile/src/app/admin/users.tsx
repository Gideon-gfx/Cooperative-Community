import { useState } from 'react';
import { Text, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../../auth/AuthContext';
import { api, errMsg } from '../../api/client';
import { Button, Card, Loading, Screen, s } from '../../components/ui';
import { Field } from '../../components/widgets';

interface AdminUser {
  id: string;
  fullName: string;
  email: string | null;
  phoneNumber: string | null;
  role: string;
  createdAt: string;
}

const joinedDate = (value: string) => new Date(value).toLocaleDateString();

export default function AdminUsers() {
  const { user } = useAuth();
  const [search, setSearch] = useState('');
  const [skip, setSkip] = useState(0);
  const users = useQuery({
    queryKey: ['admin-users', search, skip],
    enabled: user?.role === 'ADMIN',
    queryFn: async () => {
      const params = new URLSearchParams({ skip: String(skip) });
      if (search.trim()) params.set('q', search.trim());
      return (await api.get<{ users: AdminUser[]; total: number }>(`/auth/admin/users?${params.toString()}`)).data;
    },
  });

  if (user?.role !== 'ADMIN') {
    return <Screen><Card><Text style={s.h3}>Administrator access required</Text></Card></Screen>;
  }
  if (users.isLoading) return <Loading />;
  if (users.isError || !users.data) {
    return <Screen><Card><Text style={s.h3}>Could not load users</Text><Text style={s.muted}>{errMsg(users.error)}</Text></Card></Screen>;
  }

  return (
    <Screen>
      <Text style={s.h1}>Users</Text>
      <Text style={s.muted}>Search accounts and review their current platform role.</Text>
      <Field
        label="Search users"
        value={search}
        onChangeText={(value) => { setSearch(value); setSkip(0); }}
        placeholder="Name, email or phone"
      />
      <Text style={s.muted}>Showing {users.data.users.length} of {users.data.total} users</Text>
      {users.data.users.map((account) => (
        <Card key={account.id} style={{ gap: 6 }}>
          <Text style={s.h3}>{account.fullName}</Text>
          <Text style={s.muted}>{account.email ?? account.phoneNumber ?? 'No contact details'}</Text>
          <Text style={s.muted}>{account.role} · Joined {joinedDate(account.createdAt)}</Text>
        </Card>
      ))}
      {users.data.users.length === 0 && <Text style={s.muted}>No users match that search.</Text>}
      {users.data.total > 50 && (
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Button title="Previous" variant="outline" disabled={skip === 0} onPress={() => setSkip((page) => Math.max(0, page - 50))} />
          <Button title="Next" variant="outline" disabled={skip + users.data.users.length >= users.data.total} onPress={() => setSkip((page) => page + 50)} />
        </View>
      )}
    </Screen>
  );
}
