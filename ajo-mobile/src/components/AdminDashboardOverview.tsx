import { useState } from 'react';
import { Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert } from './feedback';
import { api, errMsg, money } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { Button, Card, Loading, Screen, Sheet, s } from './ui';
import { Field, SectionTitle } from './widgets';
import { colors } from '../theme';

interface PendingCollector {
  id: string;
  fullName: string;
  email: string | null;
  phoneNumber: string | null;
  createdAt: string;
}

interface IdentityReview {
  userId: string;
  identityReviewKind: 'BVN' | 'NIN';
  identityRequestedAt: string | null;
  fullName: string;
  email: string | null;
  phoneNumber: string | null;
  groups: string[];
}

interface PendingSupplier {
  id: string;
  businessName: string;
  supplierType: string;
  createdAt: string;
  user: { fullName: string; email: string | null; phoneNumber: string | null };
}

interface AssistantApplication {
  id: string;
  userId: string;
  services: string;
  feeNaira: number;
  feeDetails: string | null;
  applicant: { fullName: string; email: string | null; phoneNumber: string | null } | null;
}

interface AdminDispute {
  id: string;
  kind: string;
  description: string;
  status: 'OPEN' | 'ESCALATED' | 'RESOLVED';
  raisedByName?: string;
  groupName?: string;
  createdAt: string;
}

interface MasterApplication {
  userId: string;
  name: string;
  tradeCategories: string[];
  appliedAt: string;
}

interface PlanPrice {
  id: string;
  plan: 'ORGANIZER' | 'MEMBER_PLUS';
  interval: 'MONTHLY' | 'YEARLY';
  amount: number;
  effectiveFrom: string;
}

interface RevenueReport {
  subscriptions: { active: number; mrr: number; arr: number };
  commission: { pending: number; outstandingTotal: number; collected: number };
  gatewayFees: { estimate: boolean; estimatedFees: number };
}

interface AdminDashboardData {
  collectors: PendingCollector[];
  identityReviews: IdentityReview[];
  suppliers: PendingSupplier[];
  assistants: AssistantApplication[];
  disputes: AdminDispute[];
  masters: MasterApplication[];
  prices: PlanPrice[];
  revenue: RevenueReport;
}

const requestedAt = (value: string) => new Date(value).toLocaleDateString();

export default function AdminDashboardOverview() {
  const { user } = useAuth();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [resolvingDispute, setResolvingDispute] = useState<AdminDispute | null>(null);
  const [resolution, setResolution] = useState('');
  const [reviewingMaster, setReviewingMaster] = useState<MasterApplication | null>(null);
  const [masterNote, setMasterNote] = useState('');
  const [editingPrice, setEditingPrice] = useState<PlanPrice | null>(null);
  const [priceAmount, setPriceAmount] = useState('');

  const dashboard = useQuery({
    queryKey: ['admin-dashboard'],
    enabled: user?.role === 'ADMIN',
    staleTime: 30_000,
    refetchInterval: 60_000,
    queryFn: async () => {
      const [collectors, identityReviews, suppliers, assistants, disputes, masters, prices, revenue] = await Promise.all([
        api.get<{ collectors: PendingCollector[] }>('/auth/admin/collectors/pending'),
        api.get<{ reviews: IdentityReview[] }>('/payments/custody/admin/identity-reviews'),
        api.get<{ suppliers: PendingSupplier[] }>('/ccgb/admin/suppliers/pending'),
        api.get<{ applications: AssistantApplication[] }>('/financial-assistance/admin/applications'),
        api.get<{ disputes: AdminDispute[] }>('/disputes'),
        api.get<{ applications: MasterApplication[] }>('/contracts/masters/pending'),
        api.get<{ prices: PlanPrice[] }>('/admin/billing/prices'),
        api.get<RevenueReport>('/admin/revenue'),
      ]);
      return {
        collectors: collectors.data.collectors,
        identityReviews: identityReviews.data.reviews,
        suppliers: suppliers.data.suppliers,
        assistants: assistants.data.applications,
        disputes: disputes.data.disputes.filter((dispute) => dispute.status !== 'RESOLVED'),
        masters: masters.data.applications,
        prices: prices.data.prices,
        revenue: revenue.data,
      } satisfies AdminDashboardData;
    },
  });

  const runAction = async (key: string, action: () => Promise<unknown>, onSuccess?: () => void) => {
    setBusyAction(key);
    try {
      await action();
      await queryClient.invalidateQueries({ queryKey: ['admin-dashboard'] });
      onSuccess?.();
    } catch (error) {
      Alert.alert('Could not complete admin action', errMsg(error));
    } finally {
      setBusyAction(null);
    }
  };

  if (user?.role !== 'ADMIN') {
    return <Screen><Card><Text style={s.h3}>Administrator access required</Text></Card></Screen>;
  }
  if (dashboard.isLoading) return <Loading />;
  if (dashboard.isError || !dashboard.data) {
    return (
      <Screen>
        <Card style={{ gap: 10 }}>
          <Text style={s.h3}>Could not load the admin dashboard</Text>
          <Text style={s.muted}>{errMsg(dashboard.error)}</Text>
          <Button title="Try again" variant="accent" onPress={() => dashboard.refetch()} />
        </Card>
      </Screen>
    );
  }

  const data = dashboard.data;
  const decideMaster = (approve: boolean) => {
    if (!reviewingMaster) return;
    const master = reviewingMaster;
    const note = masterNote.trim();
    void runAction(`master:${master.userId}`, () => api.patch(`/contracts/masters/${master.userId}/decision`, {
      approve,
      ...(note ? { note } : {}),
    }), () => {
      setReviewingMaster(null);
      setMasterNote('');
    });
  };
  const resolve = () => {
    if (!resolvingDispute || resolution.trim().length < 3) return;
    const dispute = resolvingDispute;
    const note = resolution.trim();
    void runAction(`dispute:${dispute.id}`, () => api.patch(`/disputes/${dispute.id}/resolve`, { resolution: note }), () => {
      setResolvingDispute(null);
      setResolution('');
    });
  };
  const savePrice = () => {
    if (!editingPrice || !Number.isFinite(Number(priceAmount)) || Number(priceAmount) < 0) return;
    const price = editingPrice;
    void runAction(`price:${price.id}`, () => api.put('/admin/billing/prices', {
      plan: price.plan,
      interval: price.interval,
      amount: Number(priceAmount),
    }), () => {
      setEditingPrice(null);
      setPriceAmount('');
    });
  };

  return (
    <Screen>
      <Text style={s.h1}>Overview</Text>
      <Text style={s.muted}>Review requests, resolve escalations, and monitor platform operations.</Text>

      <SectionTitle>Needs review</SectionTitle>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {[
          ['Collectors', data.collectors.length],
          ['Identity reviews', data.identityReviews.length],
          ['Suppliers', data.suppliers.length],
          ['Assistants', data.assistants.length],
          ['Disputes', data.disputes.length],
          ['Trade masters', data.masters.length],
        ].map(([label, count]) => (
          <Card key={label} style={{ flexGrow: 1, minWidth: '30%', alignItems: 'center', padding: 12 }}>
            <Text style={{ color: colors.primary, fontSize: 24, fontWeight: '800' }}>{count}</Text>
            <Text style={s.muted}>{label}</Text>
          </Card>
        ))}
      </View>

      <SectionTitle>Collector approvals</SectionTitle>
      {data.collectors.length === 0 && <Text style={s.muted}>No collectors are waiting for approval.</Text>}
      {data.collectors.map((collector) => (
        <Card key={collector.id} style={{ gap: 8 }}>
          <Text style={s.h3}>{collector.fullName}</Text>
          <Text style={s.muted}>{collector.email ?? collector.phoneNumber ?? 'No contact details'} · Applied {requestedAt(collector.createdAt)}</Text>
          <Button
            title="Approve collector"
            loading={busyAction === `collector:${collector.id}`}
            onPress={() => runAction(`collector:${collector.id}`, () => api.patch(`/auth/admin/collectors/${collector.id}/approve`))}
          />
        </Card>
      ))}

      <SectionTitle>Custodian identity reviews</SectionTitle>
      <Text style={s.muted}>Review the person who will hold group contributions. Check the original ID through the approved secure process; never ask for a BVN/NIN in chat. ÀJỌ stores only the review result.</Text>
      {data.identityReviews.length === 0 && <Text style={s.muted}>No custodian identity reviews are waiting.</Text>}
      {data.identityReviews.map((review) => (
        <Card key={review.userId} style={{ gap: 8 }}>
          <Text style={s.h3}>{review.fullName} · {review.identityReviewKind}</Text>
          <Text style={s.muted}>{review.email ?? review.phoneNumber ?? 'No contact details'} · Requested {review.identityRequestedAt ? requestedAt(review.identityRequestedAt) : 'date unavailable'}</Text>
          {review.groups.length > 0 && <Text style={s.body}>Named custodian for: {review.groups.join(', ')}</Text>}
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Button
              style={{ flex: 1 }}
              title="Confirm identity reviewed"
              loading={busyAction === `identity:${review.userId}:APPROVED`}
              onPress={() => runAction(`identity:${review.userId}:APPROVED`, () => api.patch(`/payments/custody/admin/identity-reviews/${review.userId}`, { status: 'APPROVED' }))}
            />
            <Button
              style={{ flex: 1 }}
              title="Reject"
              variant="danger"
              loading={busyAction === `identity:${review.userId}:REJECTED`}
              onPress={() => runAction(`identity:${review.userId}:REJECTED`, () => api.patch(`/payments/custody/admin/identity-reviews/${review.userId}`, { status: 'REJECTED' }))}
            />
          </View>
        </Card>
      ))}

      <SectionTitle>Supplier approvals</SectionTitle>
      {data.suppliers.length === 0 && <Text style={s.muted}>No suppliers are waiting for approval.</Text>}
      {data.suppliers.map((supplier) => (
        <Card key={supplier.id} style={{ gap: 8 }}>
          <Text style={s.h3}>{supplier.businessName}</Text>
          <Text style={s.muted}>{supplier.supplierType.replace(/_/g, ' ')} · {supplier.user.fullName}</Text>
          <Text style={s.muted}>{supplier.user.email ?? supplier.user.phoneNumber ?? 'No contact details'} · Applied {requestedAt(supplier.createdAt)}</Text>
          <Button
            title="Approve supplier"
            loading={busyAction === `supplier:${supplier.id}`}
            onPress={() => runAction(`supplier:${supplier.id}`, () => api.patch(`/ccgb/admin/suppliers/${supplier.id}/approve`, { approved: true }))}
          />
        </Card>
      ))}

      <SectionTitle>Financial assistant applications</SectionTitle>
      {data.assistants.length === 0 && <Text style={s.muted}>No assistant applications are waiting for review.</Text>}
      {data.assistants.map((application) => (
        <Card key={application.id} style={{ gap: 8 }}>
          <Text style={s.h3}>{application.applicant?.fullName ?? 'Applicant'}</Text>
          <Text style={s.body}>{application.services}</Text>
          <Text style={s.muted}>Proposed fee: {money(application.feeNaira)}{application.feeDetails ? ` · ${application.feeDetails}` : ''}</Text>
          <Text style={s.muted}>{application.applicant?.email ?? application.applicant?.phoneNumber ?? 'No contact details'}</Text>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Button
              style={{ flex: 1 }}
              title="Approve"
              loading={busyAction === `assistant:${application.id}:APPROVED`}
              onPress={() => runAction(`assistant:${application.id}:APPROVED`, () => api.patch(`/financial-assistance/admin/applications/${application.id}/review`, { status: 'APPROVED' }))}
            />
            <Button
              style={{ flex: 1 }}
              title="Reject"
              variant="danger"
              loading={busyAction === `assistant:${application.id}:REJECTED`}
              onPress={() => runAction(`assistant:${application.id}:REJECTED`, () => api.patch(`/financial-assistance/admin/applications/${application.id}/review`, { status: 'REJECTED' }))}
            />
          </View>
        </Card>
      ))}

      <SectionTitle>Disputes needing a response</SectionTitle>
      {data.disputes.length === 0 && <Text style={s.muted}>No unresolved disputes need attention.</Text>}
      {data.disputes.map((dispute) => (
        <Card key={dispute.id} style={{ gap: 8 }}>
          <Text style={s.h3}>{dispute.kind.replace(/_/g, ' ')}</Text>
          <Text style={s.muted}>{dispute.groupName ?? 'Community group'} · Raised by {dispute.raisedByName ?? 'a member'} · {requestedAt(dispute.createdAt)}</Text>
          <Text style={s.body}>{dispute.description}</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <Text style={s.muted}>{dispute.status}</Text>
            <Button title="Respond to dispute" onPress={() => { setResolvingDispute(dispute); setResolution(''); }} />
          </View>
        </Card>
      ))}

      <SectionTitle>Trade master applications</SectionTitle>
      {data.masters.length === 0 && <Text style={s.muted}>No trade master applications are waiting for review.</Text>}
      {data.masters.map((master) => (
        <Card key={master.userId} style={{ gap: 8 }}>
          <Text style={s.h3}>{master.name}</Text>
          <Text style={s.muted}>{master.tradeCategories.join(', ')} · Applied {requestedAt(master.appliedAt)}</Text>
          <Button title="Review application" variant="outline" onPress={() => { setReviewingMaster(master); setMasterNote(''); }} />
        </Card>
      ))}

      <SectionTitle>Financial overview</SectionTitle>
      <Card style={{ gap: 8 }}>
        <Text style={s.body}>Active subscriptions: <Text style={{ fontWeight: '700' }}>{data.revenue.subscriptions.active}</Text></Text>
        <Text style={s.body}>Monthly recurring revenue: <Text style={{ fontWeight: '700' }}>{money(data.revenue.subscriptions.mrr)}</Text></Text>
        <Text style={s.body}>Annual recurring revenue: <Text style={{ fontWeight: '700' }}>{money(data.revenue.subscriptions.arr)}</Text></Text>
        <Text style={s.body}>Outstanding commission invoices: <Text style={{ fontWeight: '700' }}>{money(data.revenue.commission.outstandingTotal)}</Text></Text>
        <Text style={s.body}>Estimated gateway fees: <Text style={{ fontWeight: '700' }}>{money(data.revenue.gatewayFees.estimatedFees)}</Text>{data.revenue.gatewayFees.estimate ? ' (estimate)' : ''}</Text>
      </Card>

      <SectionTitle>Subscription pricing</SectionTitle>
      {data.prices.map((price) => (
        <Card key={price.id} style={{ gap: 8 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
            <Text style={s.h3}>{price.plan.replace(/_/g, ' ')} · {price.interval.toLowerCase()}</Text>
            <Text style={s.h3}>{money(price.amount)}</Text>
          </View>
          <Text style={s.muted}>Effective {requestedAt(price.effectiveFrom)}</Text>
          <Button title="Set new price" variant="outline" onPress={() => { setEditingPrice(price); setPriceAmount(String(price.amount)); }} />
        </Card>
      ))}
      {data.prices.length === 0 && <Text style={s.muted}>No subscription prices are configured.</Text>}

      <SectionTitle>Administration tools</SectionTitle>
      <Button title="Financial assistant program" variant="outline" onPress={() => router.push('/financial-assistance')} />

      <Sheet title="Respond to dispute" visible={!!resolvingDispute} onClose={() => setResolvingDispute(null)}>
        <View style={{ gap: 10 }}>
          <Text style={s.muted}>{resolvingDispute?.description}</Text>
          <Text style={s.muted}>Your response will be emailed to the person who raised this dispute, and the case will be marked resolved.</Text>
          <Field label="Response to member" value={resolution} onChangeText={setResolution} multiline maxLength={600} />
          <Button title="Send response and resolve" loading={busyAction === `dispute:${resolvingDispute?.id}`} disabled={resolution.trim().length < 3} onPress={resolve} />
        </View>
      </Sheet>

      <Sheet title="Review trade master" visible={!!reviewingMaster} onClose={() => setReviewingMaster(null)}>
        <View style={{ gap: 10 }}>
          <Text style={s.body}>{reviewingMaster?.name}: {reviewingMaster?.tradeCategories.join(', ')}</Text>
          <Field label="Decision note (required to reject)" value={masterNote} onChangeText={setMasterNote} maxLength={300} multiline />
          <Button title="Approve" loading={busyAction === `master:${reviewingMaster?.userId}`} onPress={() => decideMaster(true)} />
          <Button title="Reject" variant="danger" loading={busyAction === `master:${reviewingMaster?.userId}`} disabled={masterNote.trim().length < 3} onPress={() => decideMaster(false)} />
        </View>
      </Sheet>

      <Sheet title="Set subscription price" visible={!!editingPrice} onClose={() => setEditingPrice(null)}>
        <View style={{ gap: 10 }}>
          <Text style={s.muted}>{editingPrice?.plan.replace(/_/g, ' ')} · {editingPrice?.interval.toLowerCase()}</Text>
          <Field label="New price (NGN)" value={priceAmount} onChangeText={setPriceAmount} keyboardType="decimal-pad" />
          <Button
            title="Save effective-dated price"
            loading={busyAction === `price:${editingPrice?.id}`}
            disabled={!priceAmount.trim() || !Number.isFinite(Number(priceAmount)) || Number(priceAmount) < 0}
            onPress={savePrice}
          />
        </View>
      </Sheet>
    </Screen>
  );
}
