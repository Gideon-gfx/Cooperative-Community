import { useState } from 'react';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { format } from 'date-fns';
import {
  ArrowRight,
  Bell,
  CheckCircle2,
  CircleAlert,
  Coins,
  Home,
  LogOut,
  ShoppingBasket,
  Users,
} from 'lucide-react';
import { api, naira } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { Loading, StatusBadge } from '../components/ui';

interface AjoCard {
  id: string;
  title: string;
  groupName: string;
  status: string;
  amountPerMember: string;
  myCollectionDate: string | null;
  nextDueAt: string | null;
}
interface Notice {
  contributionId: string;
  poolId: string;
  poolTitle: string;
  recipientName: string;
  amount: string;
  dueAt: string;
  kind: 'DUE' | 'MISSED';
}
interface FoodCard {
  id: string;
  status: string;
  contributionAmt: string;
  currentMembers: number;
  targetMembers: number;
  liveWindowEnd: string;
  group: { name: string };
  winningProduct: { name: string } | null;
}
interface GroupCard { id: string; name: string }

type DashboardTab = 'overview' | 'ajo' | 'food' | 'groups';
const fmt = (date: string | null) => (date ? format(new Date(date), 'd MMM yyyy') : '—');

const navigation: { id: DashboardTab; label: string; icon: typeof Home }[] = [
  { id: 'overview', label: 'Overview', icon: Home },
  { id: 'ajo', label: 'Àjọ savings', icon: Coins },
  { id: 'food', label: 'Food pools', icon: ShoppingBasket },
  { id: 'groups', label: 'My groups', icon: Users },
];

function EmptyState({ children }: { children: ReactNode }) {
  return <div className="rounded-2xl border border-dashed border-[#E8D5C0] bg-white/70 px-6 py-10 text-center text-base text-cocoa-muted">{children}</div>;
}

export default function Dashboard() {
  const { user, logout } = useAuth();
  const [tab, setTab] = useState<DashboardTab>('overview');
  const [showBell, setShowBell] = useState(false);

  const ajo = useQuery({
    queryKey: ['my-ajo'],
    queryFn: async () => (await api.get<{ pools: AjoCard[]; notifications: Notice[] }>('/ajo/my-pools')).data,
  });
  const food = useQuery({
    queryKey: ['my-food'],
    queryFn: async () => (await api.get<{ pools: FoodCard[] }>('/ccgb/my-pools')).data.pools,
  });
  const groups = useQuery({
    queryKey: ['my-groups'],
    queryFn: async () => (await api.get<{ groups: GroupCard[] }>('/groups/mine')).data.groups,
  });
  const profile = useQuery({
    queryKey: ['profile'],
    queryFn: async () => (await api.get<{ user: { walletBalance: string } }>('/auth/profile')).data.user,
  });

  const ajoPools = ajo.data?.pools ?? [];
  const foodPools = food.data ?? [];
  const myGroups = groups.data ?? [];
  const notices = ajo.data?.notifications ?? [];
  const displayName = user?.fullName.trim().split(/\s+/)[0] || 'there';
  const hasError = ajo.isError || food.isError || groups.isError || profile.isError;

  const renderAjoPools = () => (
    ajo.isLoading ? <Loading /> : ajoPools.length ? (
      <div className="grid gap-4 xl:grid-cols-2">
        {ajoPools.map((pool) => (
          <Link key={pool.id} to={`/ajo/${pool.id}`} className="group rounded-2xl bg-white p-5 shadow-sm ring-1 ring-[#EEDFCB] transition hover:-translate-y-0.5 hover:shadow-md">
            <div className="flex items-start justify-between gap-3">
              <div><h3 className="text-xl font-bold text-cocoa">{pool.title}</h3><p className="mt-1 text-cocoa-muted">{pool.groupName}</p></div>
              <StatusBadge status={pool.status} />
            </div>
            <p className="mt-5 text-2xl font-extrabold text-primary">{naira(pool.amountPerMember)}<span className="ml-1 text-sm font-medium text-cocoa-muted">per turn</span></p>
            <div className="mt-4 flex flex-wrap gap-x-6 gap-y-2 border-t border-[#F2E9DD] pt-4 text-sm text-cocoa-muted">
              <span>Next due <b className="text-cocoa">{fmt(pool.nextDueAt)}</b></span>
              <span>Your turn <b className="text-cocoa">{fmt(pool.myCollectionDate)}</b></span>
            </div>
          </Link>
        ))}
      </div>
    ) : <EmptyState>You are not in an Àjọ savings pool yet. Ask your group collector to invite you.</EmptyState>
  );

  const renderFoodPools = () => (
    food.isLoading ? <Loading /> : foodPools.length ? (
      <div className="grid gap-4 xl:grid-cols-2">
        {foodPools.map((pool) => (
          <Link key={pool.id} to={`/food/${pool.id}`} className="group rounded-2xl bg-white p-5 shadow-sm ring-1 ring-[#EEDFCB] transition hover:-translate-y-0.5 hover:shadow-md">
            <div className="flex items-start justify-between gap-3">
              <div><h3 className="text-xl font-bold text-cocoa">{pool.group.name}</h3><p className="mt-1 text-cocoa-muted">Community food pool</p></div>
              <StatusBadge status={pool.status} />
            </div>
            <p className="mt-5 text-2xl font-extrabold text-cocoa">{naira(pool.contributionAmt)}<span className="ml-1 text-sm font-medium text-cocoa-muted">per share</span></p>
            <div className="mt-4">
              <div className="mb-2 flex justify-between text-sm text-cocoa-muted"><span>Members</span><b className="text-cocoa">{pool.currentMembers} / {pool.targetMembers}</b></div>
              <div className="h-2.5 overflow-hidden rounded-full bg-[#F2E9DD]">
                <div className="h-full rounded-full bg-accent" style={{ width: `${pool.targetMembers ? Math.min(100, (pool.currentMembers / pool.targetMembers) * 100) : 0}%` }} />
              </div>
            </div>
            <p className="mt-4 text-sm text-cocoa-muted">{pool.winningProduct ? <>Winning choice: <b className="text-cocoa">{pool.winningProduct.name}</b></> : <>Voting closes <b className="text-cocoa">{fmt(pool.liveWindowEnd)}</b></>}</p>
          </Link>
        ))}
      </div>
    ) : <EmptyState>You are not in a food pool yet. Join a community pool to compare products and vote together.</EmptyState>
  );

  const renderGroups = () => (
    groups.isLoading ? <Loading /> : myGroups.length ? (
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {myGroups.map((group) => (
          <Link key={group.id} to={`/groups/${group.id}`} className="flex min-h-36 items-center gap-4 rounded-2xl bg-white p-5 shadow-sm ring-1 ring-[#EEDFCB] transition hover:-translate-y-0.5 hover:shadow-md">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#FBE3EA] text-zobo"><Users size={22} /></span>
            <span className="min-w-0 flex-1"><b className="block truncate text-lg text-cocoa">{group.name}</b><span className="text-sm text-cocoa-muted">Open group conversation</span></span>
            <ArrowRight size={18} className="text-cocoa-muted" />
          </Link>
        ))}
      </div>
    ) : <EmptyState>No groups are linked to your account yet. Ask your Baba Àlàjọ to invite your phone number.</EmptyState>
  );

  return (
    <div className="min-h-screen bg-[#FFF9F1] text-cocoa">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-72 flex-col border-r border-[#EEDFCB] bg-[#FFFCF7] px-5 py-6 lg:flex">
        <Link to="/" className="mb-10 flex items-center gap-3 rounded-xl" aria-label="ÀJỌ home">
          <img src="/ajo-logo.png" alt="" className="h-11 w-11 rounded-xl" />
          <span><b className="block text-lg leading-tight">CC-ÀJỌ</b><span className="text-xs text-cocoa-muted">Community dashboard</span></span>
        </Link>
        <p className="mb-3 px-3 text-xs font-bold uppercase tracking-[0.16em] text-cocoa-muted">Workspace</p>
        <nav className="space-y-1" aria-label="Dashboard">
          {navigation.map(({ id, label, icon: Icon }) => (
            <button key={id} onClick={() => setTab(id)} aria-current={tab === id ? 'page' : undefined}
              className={`flex min-h-12 w-full items-center gap-3 rounded-xl px-3 text-left text-sm font-semibold transition ${tab === id ? 'bg-primary text-white shadow-sm' : 'text-cocoa-muted hover:bg-[#F6EBDD] hover:text-cocoa'}`}>
              <Icon size={19} />{label}
              {id === 'ajo' && notices.length > 0 && <span className={`ml-auto rounded-full px-2 py-0.5 text-xs ${tab === id ? 'bg-white/20 text-white' : 'bg-red-100 text-warning'}`}>{notices.length}</span>}
            </button>
          ))}
        </nav>
        <div className="mt-auto rounded-2xl bg-[#F7EBDD] p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-cocoa-muted">Signed in as</p>
          <p className="mt-1 truncate font-bold">{user?.fullName}</p>
          <p className="truncate text-sm text-cocoa-muted">{user?.email}</p>
          <button onClick={logout} className="mt-4 flex min-h-10 items-center gap-2 text-sm font-semibold text-primary hover:text-primary-dark"><LogOut size={17} /> Log out</button>
        </div>
      </aside>

      <main className="min-h-screen lg:ml-72">
        <div className="mx-auto max-w-7xl px-4 pb-10 pt-5 sm:px-7 lg:px-10 lg:pt-8">
          <header className="mb-7 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <img src="/ajo-logo.png" alt="" className="h-10 w-10 rounded-xl lg:hidden" />
              <div>
                <p className="text-sm font-semibold text-cocoa-muted">Your community, in one place</p>
                <h1 className="mt-1 text-2xl font-extrabold tracking-tight sm:text-3xl">{tab === 'overview' ? `Welcome, ${displayName}` : navigation.find((item) => item.id === tab)?.label}</h1>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <div className="hidden rounded-xl bg-white px-4 py-2 text-right shadow-sm ring-1 ring-[#EEDFCB] sm:block">
                <span className="block text-xs text-cocoa-muted">Wallet</span><b className="text-primary">{naira(profile.data?.walletBalance ?? 0)}</b>
              </div>
              <div className="relative">
                <button className="relative flex h-12 w-12 items-center justify-center rounded-xl bg-white text-cocoa shadow-sm ring-1 ring-[#EEDFCB] hover:bg-[#FFF3E5]" onClick={() => setShowBell((value) => !value)} aria-label="Notifications" aria-expanded={showBell}>
                  <Bell size={20} />
                  {notices.length > 0 && <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-warning px-1 text-xs font-bold text-white">{notices.length}</span>}
                </button>
                {showBell && <div className="absolute right-0 top-14 z-40 w-80 max-w-[90vw] rounded-2xl bg-white p-3 shadow-xl ring-1 ring-[#EEDFCB]">
                  <p className="px-3 py-2 font-bold">Notifications</p>
                  {notices.length === 0 && <p className="p-3 text-sm text-cocoa-muted">You’re all caught up.</p>}
                  {notices.map((notice) => (
                    <Link key={notice.contributionId} to={`/ajo/${notice.poolId}`} onClick={() => setShowBell(false)} className={`block rounded-xl p-3 text-sm ${notice.kind === 'MISSED' ? 'bg-red-50 text-warning' : 'hover:bg-[#FFF9F1]'}`}>
                      <b>{notice.kind === 'MISSED' ? 'Missed payment' : 'Contribution due'}</b><br />
                      {naira(notice.amount)} for {notice.recipientName} · {notice.poolTitle} · {fmt(notice.dueAt)}
                    </Link>
                  ))}
                </div>}
              </div>
              <button onClick={logout} className="flex h-12 w-12 items-center justify-center rounded-xl bg-white text-cocoa shadow-sm ring-1 ring-[#EEDFCB] hover:bg-[#FFF3E5] lg:hidden" aria-label="Log out"><LogOut size={19} /></button>
            </div>
          </header>

          <nav className="mb-6 flex gap-2 overflow-x-auto pb-1 lg:hidden" aria-label="Dashboard sections">
            {navigation.map(({ id, label, icon: Icon }) => (
              <button key={id} onClick={() => setTab(id)} aria-current={tab === id ? 'page' : undefined}
                className={`flex min-h-11 shrink-0 items-center gap-2 rounded-xl px-4 text-sm font-semibold ${tab === id ? 'bg-primary text-white' : 'bg-white text-cocoa-muted ring-1 ring-[#EEDFCB]'}`}>
                <Icon size={17} />{label}
              </button>
            ))}
          </nav>

          {hasError && <div role="alert" className="mb-5 flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-warning"><CircleAlert size={18} />Some dashboard information could not be loaded. Please refresh to try again.</div>}

          {tab === 'overview' && (
            <>
              <section className="mb-6 overflow-hidden rounded-3xl bg-gradient-to-br from-cocoa-night to-[#4B2418] p-6 text-white shadow-lg sm:p-8">
                <div className="grid gap-7 md:grid-cols-[1fr_auto] md:items-end">
                  <div>
                    <p className="text-sm font-semibold uppercase tracking-[0.18em] text-[#F9B47D]">Member dashboard</p>
                    <h2 className="mt-3 max-w-2xl text-3xl font-extrabold leading-tight sm:text-4xl">Good things grow when we pool together.</h2>
                    <p className="mt-3 max-w-xl text-sm leading-6 text-white/75">Keep track of your savings turns, group food pools, and the people you work toward goals with.</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button onClick={() => setTab('ajo')} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-white px-4 text-sm font-bold text-cocoa hover:bg-[#FFF0D2]">View Àjọ pools <ArrowRight size={17} /></button>
                    <button onClick={() => setTab('groups')} className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-white/30 px-4 text-sm font-semibold text-white hover:bg-white/10">My groups</button>
                  </div>
                </div>
              </section>

              <section className="mb-8 grid gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-label="Account summary">
                <article className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-[#EEDFCB]">
                  <div className="flex items-center justify-between"><span className="text-sm font-semibold text-cocoa-muted">Wallet balance</span><span className="rounded-xl bg-[#FBE3EA] p-2 text-zobo"><Coins size={19} /></span></div>
                  <p className="mt-4 text-2xl font-extrabold">{naira(profile.data?.walletBalance ?? 0)}</p><p className="mt-1 text-xs text-cocoa-muted">Your recorded balance</p>
                </article>
                <button onClick={() => setTab('ajo')} className="rounded-2xl bg-white p-5 text-left shadow-sm ring-1 ring-[#EEDFCB] transition hover:-translate-y-0.5 hover:shadow-md">
                  <div className="flex items-center justify-between"><span className="text-sm font-semibold text-cocoa-muted">Àjọ savings</span><span className="rounded-xl bg-primary-light p-2 text-primary"><Coins size={19} /></span></div>
                  <p className="mt-4 text-2xl font-extrabold">{ajoPools.length}</p><p className="mt-1 text-xs text-cocoa-muted">Pools you’re part of</p>
                </button>
                <button onClick={() => setTab('food')} className="rounded-2xl bg-white p-5 text-left shadow-sm ring-1 ring-[#EEDFCB] transition hover:-translate-y-0.5 hover:shadow-md">
                  <div className="flex items-center justify-between"><span className="text-sm font-semibold text-cocoa-muted">Food pools</span><span className="rounded-xl bg-accent-light p-2 text-primary"><ShoppingBasket size={19} /></span></div>
                  <p className="mt-4 text-2xl font-extrabold">{foodPools.length}</p><p className="mt-1 text-xs text-cocoa-muted">Community buys in progress</p>
                </button>
                <button onClick={() => setTab('groups')} className="rounded-2xl bg-white p-5 text-left shadow-sm ring-1 ring-[#EEDFCB] transition hover:-translate-y-0.5 hover:shadow-md">
                  <div className="flex items-center justify-between"><span className="text-sm font-semibold text-cocoa-muted">My groups</span><span className="rounded-xl bg-[#E6EAF8] p-2 text-indigo"><Users size={19} /></span></div>
                  <p className="mt-4 text-2xl font-extrabold">{myGroups.length}</p><p className="mt-1 text-xs text-cocoa-muted">Community spaces</p>
                </button>
              </section>

              <div className="grid gap-6 xl:grid-cols-[1.4fr_0.8fr]">
                <section>
                  <div className="mb-4 flex items-end justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-[0.15em] text-primary">Your activity</p><h2 className="mt-1 text-xl font-extrabold">Àjọ savings</h2></div><button onClick={() => setTab('ajo')} className="text-sm font-bold text-primary hover:underline">See all</button></div>
                  {ajo.isLoading ? <Loading /> : ajoPools.length ? <div className="space-y-3">{ajoPools.slice(0, 3).map((pool) => (
                    <Link key={pool.id} to={`/ajo/${pool.id}`} className="flex items-center gap-4 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-[#EEDFCB] hover:ring-primary">
                      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary-light text-primary"><Coins size={20} /></span>
                      <span className="min-w-0 flex-1"><b className="block truncate">{pool.title}</b><span className="text-sm text-cocoa-muted">{pool.groupName} · Next due {fmt(pool.nextDueAt)}</span></span>
                      <span className="hidden text-right sm:block"><b className="block">{naira(pool.amountPerMember)}</b><span className="text-xs text-cocoa-muted">per turn</span></span>
                      <ArrowRight size={18} className="text-cocoa-muted" />
                    </Link>
                  ))}</div> : <EmptyState>No Àjọ pools yet.</EmptyState>}
                </section>
                <section>
                  <div className="mb-4 flex items-end justify-between"><div><p className="text-xs font-bold uppercase tracking-[0.15em] text-primary">Stay in the loop</p><h2 className="mt-1 text-xl font-extrabold">Your groups</h2></div><button onClick={() => setTab('groups')} className="text-sm font-bold text-primary hover:underline">See all</button></div>
                  {groups.isLoading ? <Loading /> : myGroups.length ? <div className="space-y-3">{myGroups.slice(0, 3).map((group) => (
                    <Link key={group.id} to={`/groups/${group.id}`} className="flex min-h-16 items-center gap-3 rounded-2xl bg-white px-4 py-3 shadow-sm ring-1 ring-[#EEDFCB] hover:ring-primary">
                      <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#FBE3EA] text-zobo"><Users size={18} /></span>
                      <b className="min-w-0 flex-1 truncate">{group.name}</b><ArrowRight size={17} className="text-cocoa-muted" />
                    </Link>
                  ))}</div> : <EmptyState>No groups linked yet.</EmptyState>}
                  <div className="mt-4 flex items-start gap-3 rounded-2xl border border-[#EEDFCB] bg-[#FFF3E5] p-4 text-sm">
                    <CheckCircle2 size={19} className="mt-0.5 shrink-0 text-leaf" /><p>Payments and receipts are recorded transparently with your group. Always check who holds funds before contributing.</p>
                  </div>
                </section>
              </div>
            </>
          )}

          {tab === 'ajo' && <section><p className="mb-5 max-w-2xl text-cocoa-muted">Follow contribution dates, payout turns, and receipts for your rotational savings groups.</p>{renderAjoPools()}</section>}
          {tab === 'food' && <section><p className="mb-5 max-w-2xl text-cocoa-muted">Track group food purchases, member shares, payment status, and the winning product.</p>{renderFoodPools()}</section>}
          {tab === 'groups' && <section><p className="mb-5 max-w-2xl text-cocoa-muted">Open a group to view its shared conversation and updates.</p>{renderGroups()}</section>}

          {tab !== 'overview' && (
            <footer className="mt-10 border-t border-[#EEDFCB] pt-5 text-xs leading-5 text-cocoa-muted">
              ÀJỌ records and displays group activity; in collector-custody groups, the group’s collector holds the money.
            </footer>
          )}
        </div>
      </main>
    </div>
  );
}
